import { useState, useEffect, useCallback, useRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  useScanContract,
  useGetRecentScans,
  getGetRecentScansQueryKey,
} from "@workspace/api-client-react";
import {
  ScanResult, RecentScan, OracleAnalysis, StorageCollisionReport,
  CertificateMetadata, FuzzingResult,
} from "@workspace/api-client-react/src/generated/api.schemas";
import {
  Shield, ShieldAlert, TerminalSquare, AlertTriangle, Clock, Link,
  Database, Zap, Atom, ChevronDown, Download, ShieldCheck, ShieldOff,
  Activity, FileCode2, FlaskConical, CheckCircle2, XCircle, Info,
  Scale, Bot, Sparkles, Radio, RefreshCw, TrendingDown, Eye,
  Award, BarChart3, Cpu, Lock, AlertOctagon, HardDrive, Layers,
  Fingerprint, GitBranch, Award as Medal, X, Copy, Shuffle, Terminal,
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

type SupportedNetwork =
  | "ethereum-mainnet"
  | "base-mainnet"
  | "polygon-mainnet"
  | "arbitrum-mainnet"
  | "optimism-mainnet";

const NETWORKS: { value: SupportedNetwork; label: string; short: string; color: string }[] = [
  { value: "ethereum-mainnet", label: "Ethereum Mainnet", short: "ETH",  color: "#627eea" },
  { value: "base-mainnet",     label: "Base Mainnet",     short: "BASE", color: "#0052ff" },
  { value: "polygon-mainnet",  label: "Polygon Mainnet",  short: "POL",  color: "#8247e5" },
  { value: "arbitrum-mainnet", label: "Arbitrum One",     short: "ARB",  color: "#28a0f0" },
  { value: "optimism-mainnet", label: "Optimism Mainnet", short: "OP",   color: "#ff0420" },
];

const scanSchema = z.object({
  address: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Ethereum-compatible address"),
  network: z.enum(["ethereum-mainnet", "base-mainnet", "polygon-mainnet", "arbitrum-mainnet", "optimism-mainnet"]),
});

type LiveStatus = "live" | "outdated" | "upgraded" | "error" | "checking" | null;
interface LiveCheckResult {
  address: string; network: string; current_impl: string;
  impl_changed: boolean; code_changed: boolean; current_hash: string;
  status: "live" | "outdated" | "upgraded" | "error"; checked_at: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const timeAgo = (iso: string) => {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
};
const dl = (content: string, filename: string) => {
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(new Blob([content], { type: "text/plain" })),
    download: filename,
  });
  a.click();
};
const copy = (s: string) => navigator.clipboard.writeText(s).catch(() => {});

// ─── Certificate Modal ────────────────────────────────────────────────────────
function CertificateModal({ cert, onClose }: { cert: CertificateMetadata; onClose: () => void }) {
  const json = JSON.stringify(cert, null, 2);
  const rating = cert.attributes?.find(a => a.trait_type === "Overall Rating")?.value as string ?? "—";
  const ratingColor = { GOLD: "#f59e0b", SILVER: "#94a3b8", BRONZE: "#92400e", "UNVERIFIED RISK": "#ef4444" }[rating] ?? "#22c55e";

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }}
        className="bg-background border-2 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
        style={{ borderColor: ratingColor }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-border" style={{ borderColor: ratingColor + "44" }}>
          <div className="flex items-center gap-2">
            <Medal className="w-5 h-5" style={{ color: ratingColor }} />
            <span className="font-mono font-bold text-sm uppercase tracking-wider" style={{ color: ratingColor }}>
              SENTINEL Audit Certificate — {rating}
            </span>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex justify-center p-6 border-b border-border/30">
          <img src={cert.image} alt="Certificate" className="w-full max-w-sm border border-border/30" />
        </div>
        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-2">
          {cert.attributes?.filter(a => !["Contract Address","Implementation","Code Hash (SHA-256)"].includes(a.trait_type)).map((attr) => (
            <div key={attr.trait_type} className="border border-border/50 p-2">
              <div className="text-[9px] text-muted-foreground uppercase tracking-widest font-mono">{attr.trait_type}</div>
              <div className="text-xs font-mono font-bold text-foreground truncate" title={String(attr.value)}>
                {attr.display_type === "date" ? new Date(Number(attr.value) * 1000).toLocaleDateString() : String(attr.value)}
              </div>
            </div>
          ))}
        </div>
        <div className="px-4 pb-2 text-[10px] text-muted-foreground font-mono">
          Audit ID: <span className="text-primary">{cert.audit_id}</span>
        </div>
        <div className="p-4 border-t border-border/30">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-muted-foreground font-mono uppercase tracking-widest">OpenSea-Compatible NFT Metadata</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => copy(json)}
                className="rounded-none font-mono text-[10px] border-border h-7 px-2 gap-1">
                <Copy className="w-3 h-3" />Copy JSON
              </Button>
              <Button variant="outline" size="sm" onClick={() => dl(json, `sentinel_cert_${cert.audit_id}.json`)}
                className="rounded-none font-mono text-[10px] h-7 px-2 gap-1" style={{ borderColor: ratingColor + "80", color: ratingColor }}>
                <Download className="w-3 h-3" />Download .json
              </Button>
            </div>
          </div>
          <div className="bg-black/40 p-3 max-h-40 overflow-y-auto border border-border/30">
            <pre className="text-[10px] font-mono text-foreground/70 whitespace-pre">{json.slice(0, 800)}…</pre>
          </div>
          <p className="text-[10px] text-muted-foreground mt-3 leading-relaxed">
            Deploy the JSON to IPFS (e.g. via Pinata) and mint using the resulting CID on your preferred NFT platform.
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Trust Score ──────────────────────────────────────────────────────────────
function TrustScore({ score, result }: { score: number | null | undefined; result: ScanResult }) {
  if (score == null) return null;
  const s = Math.max(0, Math.min(100, score));
  let color = "#ef4444", label = "MINIMAL";
  if (s >= 85) { color = "#f59e0b"; label = "ELITE"; }
  else if (s >= 70) { color = "#22c55e"; label = "STRONG"; }
  else if (s >= 50) { color = "#3b82f6"; label = "MODERATE"; }
  else if (s >= 30) { color = "#f97316"; label = "BASIC"; }

  const fr = result.fuzzing_result as FuzzingResult | null | undefined;
  const items = [
    { label: "Base Scan",        done: true },
    { label: "Exploit PoC",      done: !!result.exploit_poc },
    { label: "PoC Verified",     done: result.poc_verified === true },
    { label: "Formal Proofs",    done: !!(result.invariants_result?.formal_specs) },
    { label: "Fuzzing (10k)",    done: fr?.passed === true },
    { label: "MiCA Report",      done: !!result.mica_report },
    { label: "Oracle Analysis",  done: !!result.oracle_analysis },
    { label: "Forta Bot",        done: !!result.monitoring_bot_code },
    { label: "PQC Assessed",     done: result.quantum_score != null },
  ];

  return (
    <Card className="border-border bg-card rounded-none" style={{ boxShadow: `0 0 0 1px ${color}33` }}>
      <CardContent className="p-5">
        <div className="flex items-center gap-2 mb-4 border-b border-border pb-2">
          <Award className="w-4 h-4" style={{ color }} />
          <h3 className="text-xs text-muted-foreground uppercase tracking-widest">Trust Score</h3>
        </div>
        <div className="flex flex-col items-center gap-3 mb-4">
          <motion.div className="text-5xl font-bold font-mono" style={{ color }}
            initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }}>{s}</motion.div>
          <Badge variant="outline" className="rounded-none font-mono text-xs uppercase px-2 py-0.5"
            style={{ borderColor: color, color, backgroundColor: `${color}22` }}>{label} VERIFICATION</Badge>
          <div className="w-full h-1.5 bg-background border border-border overflow-hidden">
            <motion.div className="h-full" style={{ backgroundColor: color }}
              initial={{ width: 0 }} animate={{ width: `${s}%` }} transition={{ duration: 1, ease: "easeOut" }} />
          </div>
        </div>
        <div className="space-y-1.5">
          {items.map(({ label: lbl, done }) => (
            <div key={lbl} className="flex items-center gap-1.5 text-[11px]">
              {done ? <CheckCircle2 className="w-3 h-3 text-emerald-400" /> : <div className="w-3 h-3 rounded-full border border-border/50" />}
              <span className={done ? "text-foreground" : "text-muted-foreground"}>{lbl}</span>
              {lbl === "Fuzzing (10k)" && fr?.ran && (
                <span className={`ml-auto font-mono font-bold text-[10px] ${fr.passed ? "text-emerald-400" : "text-destructive"}`}>
                  {fr.passed ? `✓ ${fr.runs?.toLocaleString()}` : "✗ BROKEN"}
                </span>
              )}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Quantum Gauge ────────────────────────────────────────────────────────────
function QuantumGauge({ score }: { score: number }) {
  const c = Math.max(0, Math.min(100, score));
  const r = 48, circ = 2 * Math.PI * r, offset = circ - (c / 100) * circ;
  let color = "#ef4444", label = "CRITICAL";
  if (c >= 90) { color = "#22c55e"; label = "EXCELLENT"; }
  else if (c >= 75) { color = "#3b82f6"; label = "GOOD"; }
  else if (c >= 51) { color = "#a855f7"; label = "MODERATE"; }
  else if (c >= 26) { color = "#f97316"; label = "POOR"; }

  return (
    <Card className="border-border bg-card rounded-none">
      <CardContent className="p-5">
        <div className="flex items-center gap-2 mb-4 border-b border-border pb-2">
          <Atom className="w-4 h-4 text-blue-400" />
          <h3 className="text-xs text-muted-foreground uppercase tracking-widest">Quantum Resistance</h3>
        </div>
        <div className="flex flex-col items-center gap-3">
          <div className="relative w-28 h-28">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 110 110">
              <circle cx="55" cy="55" r={r} fill="none" stroke="hsl(var(--border))" strokeWidth="9" />
              <motion.circle cx="55" cy="55" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"
                strokeDasharray={circ} initial={{ strokeDashoffset: circ }} animate={{ strokeDashoffset: offset }}
                transition={{ duration: 1.2, ease: "easeOut" }} style={{ filter: `drop-shadow(0 0 5px ${color})` }} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <motion.span className="text-2xl font-bold font-mono" style={{ color }}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>{c}</motion.span>
              <span className="text-[9px] text-muted-foreground">/100</span>
            </div>
          </div>
          <Badge variant="outline" className="rounded-none font-mono text-[10px] uppercase px-2 py-0.5"
            style={{ borderColor: color, color, backgroundColor: `${color}22` }}>PQC {label}</Badge>
          <p className="text-[10px] text-blue-400 font-bold font-mono text-center">FIPS 203 ML-KEM · FIPS 204 ML-DSA</p>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Live Status ──────────────────────────────────────────────────────────────
function LiveBadge({ status }: { status: LiveStatus }) {
  if (!status) return null;
  if (status === "checking") return (
    <span className="flex items-center gap-1 px-2 py-1 border border-blue-500/50 bg-blue-500/10 text-blue-400 text-[10px] font-mono font-bold uppercase animate-pulse">
      <RefreshCw className="w-3 h-3 animate-spin" />CHECKING
    </span>
  );
  if (status === "live") return (
    <span className="flex items-center gap-1 px-2 py-1 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold uppercase">
      <Radio className="w-3 h-3" />LIVE
    </span>
  );
  if (status === "upgraded") return (
    <span className="flex items-center gap-1 px-2 py-1 border border-destructive/50 bg-destructive/10 text-destructive text-[10px] font-mono font-bold uppercase">
      <AlertOctagon className="w-3 h-3" />CONTRACT UPGRADED
    </span>
  );
  return (
    <span className="flex items-center gap-1 px-2 py-1 border border-amber-500/50 bg-amber-500/10 text-amber-400 text-[10px] font-mono font-bold uppercase">
      <AlertTriangle className="w-3 h-3" />STATE OUTDATED
    </span>
  );
}

function StateOutdatedBanner({ lr }: { lr: LiveCheckResult | null }) {
  if (!lr || lr.status === "live" || lr.status === "error") return null;
  const upgraded = lr.status === "upgraded";
  return (
    <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
      className={`flex items-start gap-3 p-4 border ${upgraded ? "border-destructive/60 bg-destructive/10" : "border-amber-500/60 bg-amber-500/10"}`}>
      <AlertOctagon className={`w-5 h-5 mt-0.5 shrink-0 ${upgraded ? "text-destructive" : "text-amber-500"}`} />
      <div>
        <p className={`text-sm font-bold font-mono uppercase ${upgraded ? "text-destructive" : "text-amber-400"}`}>
          {upgraded ? "⚠ Contract Has Been Upgraded" : "⚠ On-Chain State Has Changed"}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          {upgraded ? `Implementation changed to ${shortAddr(lr.current_impl)}. This audit may no longer reflect deployed code.`
            : "Bytecode at implementation address differs from scan. Re-audit recommended."}
        </p>
        <p className="text-[10px] text-muted-foreground mt-1 font-mono">Verified at {new Date(lr.checked_at).toLocaleTimeString()}</p>
      </div>
    </motion.div>
  );
}

// ─── Fuzzing Terminal ─────────────────────────────────────────────────────────
function FuzzingTerminal({ result }: { result: FuzzingResult | null | undefined }) {
  const [revealed, setRevealed] = useState(0);

  useEffect(() => {
    if (!result?.ran) return;
    const lines = result.rawOutput?.split("\n").filter(Boolean) ?? [];
    if (lines.length === 0) return;
    let i = 0;
    const interval = setInterval(() => {
      i++;
      setRevealed(i);
      if (i >= lines.length) clearInterval(interval);
    }, 18);
    return () => clearInterval(interval);
  }, [result]);

  if (!result) return (
    <div className="flex flex-col items-center justify-center py-10 text-muted-foreground gap-2">
      <Shuffle className="w-8 h-8 opacity-20" />
      <p className="text-xs">No fuzzing result available.</p>
    </div>
  );

  if (!result.ran) return (
    <div className="flex items-start gap-3 p-4 border border-border bg-background/50">
      <Info className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
      <div>
        <p className="text-xs font-bold text-muted-foreground">Fuzzing Not Executed</p>
        <p className="text-xs text-muted-foreground mt-0.5">{result.error ?? "No invariants to fuzz."}</p>
      </div>
    </div>
  );

  const lines = result.rawOutput?.split("\n").filter(Boolean) ?? [];

  return (
    <div className="space-y-4">
      {/* Result banner */}
      {result.passed === true ? (
        <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 p-4 border border-emerald-500/50 bg-emerald-500/10">
          <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
          <div>
            <p className="text-sm font-bold text-emerald-400 uppercase tracking-wide font-mono">
              ✦ ALL INVARIANTS HELD — Fuzzed {result.runs?.toLocaleString() ?? "10,000"} Transactions
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              No counterexample found across {result.runs?.toLocaleString()} randomized inputs. Trust Score +15.
            </p>
          </div>
        </motion.div>
      ) : result.passed === false ? (
        <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-start gap-3 p-4 border border-destructive/60 bg-destructive/10">
          <XCircle className="w-6 h-6 text-destructive shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <Badge variant="outline" className="rounded-none font-mono text-[10px] border-destructive text-destructive bg-destructive/20 uppercase font-bold">
                CRITICAL — INVARIANT BROKEN
              </Badge>
            </div>
            <p className="text-sm font-bold text-destructive font-mono">
              {result.failedInvariant ? `"${result.failedInvariant}"` : "Invariant violated"}
            </p>
            {result.revertReason && (
              <p className="text-xs text-muted-foreground mt-1">Revert: <span className="text-amber-400 font-mono">{result.revertReason}</span></p>
            )}
            {result.counterexample && (
              <div className="mt-2 p-3 border border-destructive/30 bg-background/80">
                <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-1 font-mono">Counterexample Inputs</p>
                <pre className="text-xs font-mono text-destructive break-all whitespace-pre-wrap">{result.counterexample}</pre>
              </div>
            )}
          </div>
        </motion.div>
      ) : null}

      {/* Forge terminal output */}
      {lines.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-2 text-[10px] text-muted-foreground uppercase tracking-widest">
            <Terminal className="w-3 h-3" />forge output
          </div>
          <div className="border border-border bg-black/60">
            <div className="px-4 py-2 border-b border-border flex items-center justify-between text-[10px] text-muted-foreground">
              <span className="text-primary font-bold font-mono">forge test --fuzz-runs 10000 --fork-url [RPC]</span>
              <span>{result.runs?.toLocaleString() ?? "—"} runs</span>
            </div>
            <div className="p-4 max-h-72 overflow-y-auto font-mono text-[11px] space-y-0.5">
              {lines.slice(0, revealed).map((line, i) => {
                const isPass = line.includes("[PASS]");
                const isFail = line.includes("[FAIL");
                const isSuite = line.includes("Suite result") || line.includes("Ran ");
                return (
                  <div key={i}
                    className={`${isPass ? "text-emerald-400" : isFail ? "text-destructive font-bold" : isSuite ? "text-primary" : "text-foreground/60"} leading-relaxed`}>
                    {line}
                  </div>
                );
              })}
              {revealed < lines.length && (
                <div className="text-muted-foreground/40 animate-pulse">▊</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Tab: Storage Safety ──────────────────────────────────────────────────────
function StorageSafetyTab({ report }: { report: StorageCollisionReport | null | undefined }) {
  if (!report) return (
    <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
      <HardDrive className="w-10 h-10 mb-3 opacity-30" />
      <p className="text-sm font-mono">No storage layout comparison available.</p>
      <p className="text-xs mt-2 max-w-sm">Storage collision analysis runs when the proxy's implementation changes between audits. Scan this address again after an upgrade to see the comparison.</p>
    </div>
  );

  const issueLabel = { slot_shift: "SLOT SHIFT", type_mismatch: "TYPE MISMATCH", variable_removed: "VAR REMOVED", variable_inserted: "VAR INSERTED" } as const;

  return (
    <div className="space-y-6">
      <div className={`flex items-start gap-3 p-4 border ${report.hasCollisions ? "border-destructive/60 bg-destructive/10" : "border-emerald-500/40 bg-emerald-500/5"}`}>
        {report.hasCollisions ? <AlertOctagon className="w-5 h-5 text-destructive shrink-0 mt-0.5" /> : <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />}
        <div>
          <p className={`text-sm font-bold font-mono uppercase ${report.hasCollisions ? "text-destructive" : "text-emerald-400"}`}>
            {report.hasCollisions ? `CRITICAL: ${report.collisions.length} Storage Collision(s) Detected` : "Storage Layout Compatible"}
          </p>
          <p className="text-xs text-muted-foreground mt-1 font-mono leading-relaxed">{report.summary}</p>
        </div>
      </div>
      {report.collisions.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest">
            <Layers className="w-3.5 h-3.5 text-destructive" />Slot Collisions ({report.collisions.length})
          </div>
          <div className="space-y-2">
            {report.collisions.map((col, i) => (
              <div key={i} className="border border-destructive/40 bg-destructive/5 p-4">
                <div className="flex items-center gap-3 mb-2 flex-wrap">
                  <Badge variant="outline" className="rounded-none font-mono text-[10px] border-destructive/60 text-destructive bg-destructive/10 uppercase">
                    CRITICAL · {issueLabel[col.issue as keyof typeof issueLabel]}
                  </Badge>
                  <span className="font-mono text-sm font-bold">{col.variableName}</span>
                  <span className="font-mono text-xs text-muted-foreground">@ slot {col.slot}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
                  {col.previousSlot && <div><span className="text-muted-foreground">Prev slot: </span><span className="text-amber-400">{col.previousSlot}</span></div>}
                  {col.previousType && <div><span className="text-muted-foreground">Prev type: </span><span className="text-amber-400">{col.previousType}</span></div>}
                  {col.currentType && <div><span className="text-muted-foreground">Curr type: </span><span className="text-destructive">{col.currentType}</span></div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {report.newVariables.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />New Variables (Safe Append)
          </div>
          <div className="border border-emerald-500/20 bg-emerald-500/5 p-4 space-y-1">
            {report.newVariables.map((v, i) => <div key={i} className="font-mono text-xs text-emerald-400">+ {v}</div>)}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Tab: Active Defense + ZK + Fuzzing ──────────────────────────────────────
type InvResult = NonNullable<ScanResult["invariants_result"]>;
type Inv = NonNullable<InvResult["invariants"]>[number];

function ActiveDefenseTab({ result }: { result: ScanResult }) {
  const inv = result.invariants_result;
  const fuzz = result.fuzzing_result as FuzzingResult | null | undefined;
  const sevIcon = (s: Inv["severity"]) =>
    s === "critical" || s === "high" ? <XCircle className="w-3.5 h-3.5 text-destructive shrink-0" /> :
    s === "medium" ? <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" /> :
    <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />;

  return (
    <div className="space-y-10">
      {/* Circuit Breaker */}
      {inv && (
        <>
          <div className={`flex items-center gap-3 p-4 border ${inv.hasCircuitBreaker ? "border-emerald-500/40 bg-emerald-500/5" : "border-destructive/40 bg-destructive/5"}`}>
            {inv.hasCircuitBreaker ? <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" /> : <ShieldOff className="w-5 h-5 text-destructive shrink-0" />}
            <div>
              <p className={`text-sm font-bold ${inv.hasCircuitBreaker ? "text-emerald-400" : "text-destructive"}`}>
                {inv.hasCircuitBreaker ? "Active Defense Detected" : "No Active Defense Mechanisms"}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {inv.erc7265Detected && "ERC-7265 Circuit Breaker · "}
                {inv.rateLimitDetected && "Rate-limiting logic · "}
                {!inv.hasCircuitBreaker && "No fail-safe detected."}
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
                          <span className="text-sm font-bold">{item.name}</span>
                          {item.ai_verified === true && (
                            <span className="flex items-center gap-1 px-1.5 py-0.5 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[9px] font-mono font-bold uppercase">
                              <CheckCircle2 className="w-2.5 h-2.5" />AI Verified
                            </span>
                          )}
                          {fuzz?.ran && fuzz.passed === true && (
                            <span className="flex items-center gap-1 px-1.5 py-0.5 border border-blue-500/50 bg-blue-500/10 text-blue-400 text-[9px] font-mono font-bold uppercase">
                              <Shuffle className="w-2.5 h-2.5" />Fuzz Survived
                            </span>
                          )}
                          {fuzz?.ran && fuzz.passed === false && fuzz.failedInvariant?.toLowerCase().includes(item.name.toLowerCase().slice(0, 6)) && (
                            <span className="flex items-center gap-1 px-1.5 py-0.5 border border-destructive/50 bg-destructive/10 text-destructive text-[9px] font-mono font-bold uppercase">
                              <XCircle className="w-2.5 h-2.5" />Fuzz BROKEN
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground font-mono">"{item.description}"</p>
                      </div>
                    </div>
                    {item.cvl && (
                      <div className="border-t border-border bg-background/50 p-3 overflow-x-auto">
                        <div className="text-[10px] text-blue-400 font-mono font-bold mb-1 uppercase tracking-widest">CVL</div>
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
                  <FlaskConical className="w-3.5 h-3.5 text-blue-400" />Certora CVL Specification
                </div>
                <Button variant="outline" size="sm" onClick={() => dl(inv.formal_specs!, `spec_${result.address.slice(0,8)}.spec`)}
                  className="rounded-none font-mono text-xs border-blue-500/50 text-blue-400 hover:bg-blue-500/10 gap-1.5 h-7 px-2">
                  <Download className="w-3 h-3" />Download .spec
                </Button>
              </div>
              <div className="border border-blue-500/30">
                <div className="bg-background px-4 py-2 border-b border-border flex justify-between text-[10px] text-muted-foreground">
                  <span className="text-blue-400 font-bold">Verification.spec</span><span>Certora / CVL</span>
                </div>
                <div className="bg-background/50 p-4 overflow-x-auto max-h-64 overflow-y-auto">
                  <pre className="text-xs font-mono text-foreground/90 whitespace-pre">{inv.formal_specs}</pre>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Live Fuzzing Terminal */}
      <div className={inv ? "border-t border-border pt-8" : ""}>
        <div className="flex items-center gap-2 mb-4 text-xs text-muted-foreground uppercase tracking-widest">
          <Shuffle className="w-3.5 h-3.5 text-blue-400" />Live Fuzzing — 10,000 Randomized Runs
          {fuzz?.ran && fuzz.passed === true && (
            <span className="flex items-center gap-1 px-2 py-0.5 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[9px] font-mono font-bold uppercase ml-2">
              <CheckCircle2 className="w-2.5 h-2.5" />INVARIANTS HELD
            </span>
          )}
          {fuzz?.ran && fuzz.passed === false && (
            <Badge variant="outline" className="rounded-none font-mono text-[9px] border-destructive text-destructive bg-destructive/10 uppercase font-bold ml-2">
              CRITICAL — BROKEN
            </Badge>
          )}
        </div>
        <FuzzingTerminal result={fuzz} />
      </div>

      {/* ZK Assessment */}
      {result.zk_keywords && (result.zk_keywords as string[]).length > 0 && (
        <div className="border-t border-border pt-8">
          <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest">
            <Cpu className="w-3.5 h-3.5 text-purple-400" />ZK-Circuit Assessment
          </div>
          <div className="flex gap-2 flex-wrap mb-4">
            {(result.zk_keywords as string[]).map(kw => (
              <span key={kw} className="flex items-center gap-1 px-2 py-1 border border-purple-500/40 bg-purple-500/10 text-purple-400 text-[10px] font-mono font-bold">
                <Cpu className="w-2.5 h-2.5" />{kw}
              </span>
            ))}
          </div>
          {result.zk_assessment
            ? <div className="prose prose-invert prose-purple max-w-none font-sans border border-purple-500/20 p-5 bg-purple-500/5">
                <ReactMarkdown>{result.zk_assessment}</ReactMarkdown>
              </div>
            : <p className="text-xs text-muted-foreground">ZK patterns detected but assessment unavailable.</p>}
        </div>
      )}

      {/* Forta Bot */}
      <div className="border-t border-border pt-8">
        <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest">
          <Bot className="w-3.5 h-3.5 text-primary" />Forta Runtime Monitoring Bot
        </div>
        {result.monitoring_bot_code ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Exploit-specific Forta detection bot for this contract.</p>
              <Button variant="outline" size="sm" onClick={() => dl(result.monitoring_bot_code!, `forta_${result.address.slice(0,8)}.ts`)}
                className="rounded-none font-mono text-xs border-primary/50 text-primary hover:bg-primary/10 gap-1.5 ml-3 h-7">
                <Download className="w-3.5 h-3.5" />Download .ts
              </Button>
            </div>
            <div className="border border-primary/30">
              <div className="bg-background px-4 py-2 border-b border-border flex justify-between text-[10px] text-muted-foreground">
                <span className="text-primary font-bold">detection-bot.ts</span><span>Forta Network</span>
              </div>
              <div className="bg-background/50 p-4 overflow-x-auto max-h-48 overflow-y-auto">
                <pre className="text-xs font-mono text-foreground/90 whitespace-pre">{result.monitoring_bot_code}</pre>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 p-4 border border-border text-xs text-muted-foreground">
            <Bot className="w-4 h-4 opacity-40" />No High-severity findings — Forta bot not generated.
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab: Oracle ──────────────────────────────────────────────────────────────
function OracleTab({ oracle }: { oracle: OracleAnalysis | null | undefined }) {
  if (!oracle) return (
    <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
      <Eye className="w-10 h-10 mb-3 opacity-30" />
      <p className="text-sm">Oracle analysis unavailable.</p>
    </div>
  );
  const riskCls = { critical: "border-destructive/60 bg-destructive/10 text-destructive", high: "border-orange-500/60 bg-orange-500/10 text-orange-500", medium: "border-amber-500/60 bg-amber-500/10 text-amber-500", low: "border-emerald-500/40 bg-emerald-500/5 text-emerald-400", none: "border-border bg-muted/20 text-muted-foreground" }[oracle.flashLoanRisk] ?? "border-border text-muted-foreground";
  return (
    <div className="space-y-6">
      <div className={`flex items-start gap-3 p-4 border ${riskCls}`}>
        <TrendingDown className="w-5 h-5 mt-0.5 shrink-0" />
        <div>
          <p className="text-sm font-bold uppercase tracking-wide">Flash Loan Risk: {oracle.flashLoanRisk.toUpperCase()}</p>
          <p className="text-xs text-muted-foreground mt-1 font-mono leading-relaxed">{oracle.flashLoanScenario}</p>
        </div>
      </div>
      <div className="flex gap-2 flex-wrap">
        {[{ ok: oracle.usesChainlink, label: "Chainlink", good: true }, { ok: oracle.usesTwap, label: "TWAP Oracle", good: true }, { ok: oracle.usesSpotPrice, label: "Spot Price", good: false }].map(({ ok, label, good }) => {
          const cls = ok ? (good ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400" : "border-destructive/50 bg-destructive/10 text-destructive") : "border-border text-muted-foreground";
          return <div key={label} className={`flex items-center gap-1.5 px-2 py-1 border text-[10px] font-mono font-bold uppercase ${cls}`}>
            {ok ? (good ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />) : <div className="w-3 h-3 rounded-full border border-border" />}{label}
          </div>;
        })}
      </div>
      {oracle.vulnerableFunctions.length > 0 && (
        <div><div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest"><AlertTriangle className="w-3.5 h-3.5 text-destructive" />Vulnerable Functions</div>
          <div className="border border-destructive/30 p-4 space-y-1">{oracle.vulnerableFunctions.map((fn, i) => <div key={i} className="text-sm font-mono"><span className="text-destructive">→ </span>{fn}</div>)}</div>
        </div>
      )}
      {oracle.recommendations.length > 0 && (
        <div><div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest"><Lock className="w-3.5 h-3.5 text-emerald-400" />Remediation</div>
          <div className="space-y-2">{oracle.recommendations.map((r, i) => <div key={i} className="flex items-start gap-3 p-3 border border-emerald-500/20 bg-emerald-500/5"><span className="text-emerald-400 font-mono text-xs font-bold shrink-0">{String(i + 1).padStart(2, "0")}.</span><p className="text-xs text-foreground/80 leading-relaxed">{r}</p></div>)}</div>
        </div>
      )}
    </div>
  );
}

// ─── Tab: Exploit PoC ─────────────────────────────────────────────────────────
function ExploitPoCTab({ poc, pocVerified, address }: { poc: string | null | undefined; pocVerified: boolean | null | undefined; address: string }) {
  if (!poc) return (
    <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
      <FileCode2 className="w-10 h-10 mb-3 opacity-30" />
      <p className="text-sm">No High-severity findings — PoC not generated.</p>
    </div>
  );
  const badge = pocVerified === true
    ? <span className="flex items-center gap-1.5 px-3 py-1 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-xs font-mono font-bold uppercase"><CheckCircle2 className="w-3.5 h-3.5" />forge test PASSED</span>
    : pocVerified === false
    ? <span className="flex items-center gap-1.5 px-3 py-1 border border-amber-500/50 bg-amber-500/10 text-amber-400 text-xs font-mono font-bold uppercase"><XCircle className="w-3.5 h-3.5" />forge test FAILED</span>
    : <span className="flex items-center gap-1.5 px-3 py-1 border border-border text-muted-foreground text-xs font-mono uppercase"><Info className="w-3.5 h-3.5" />Sandbox Unavailable</span>;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-widest"><FileCode2 className="w-3.5 h-3.5 text-destructive" />Foundry Exploit PoC</div>
        {badge}
        <Button variant="outline" size="sm" onClick={() => dl(poc, `exploit_${address.slice(0,8)}.t.sol`)}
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

// ─── Tab: Verified Proof ──────────────────────────────────────────────────────
function VerifiedProofTab({ report }: { report: string | null | undefined }) {
  if (!report) return <p className="text-sm text-muted-foreground py-4">No report available.</p>;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 p-3 border border-primary/30 bg-primary/5 text-[11px] text-primary font-mono">
        <ShieldCheck className="w-4 h-4 shrink-0" />Augmented Verification Engine — AI-assisted static analysis and formal specification. Requires expert human review before professional use.
      </div>
      <div className="prose prose-invert prose-emerald max-w-none font-sans">
        <ReactMarkdown>{report}</ReactMarkdown>
      </div>
    </div>
  );
}

// ─── GitHub Action Template ───────────────────────────────────────────────────
const CI_YAML = (apiUrl: string) => `name: SENTINEL Security Scan

on:
  pull_request:
    branches: [main, develop]

jobs:
  sentinel-audit:
    runs-on: ubuntu-latest
    name: SENTINEL — Smart Contract Security Audit
    steps:
      - name: Run SENTINEL scan
        id: scan
        run: |
          RESULT=$(curl -sf -X POST "${apiUrl}/api/scan" \\
            -H "Content-Type: application/json" \\
            -d '{"address": "\${{ vars.CONTRACT_ADDRESS }}", "network": "\${{ vars.NETWORK || '"'"'ethereum-mainnet'"'"' }}"}')

          TRUST=$(echo $RESULT | jq -r '.trust_score // 0')
          HIGH=$(echo $RESULT | jq -r '.slither_raw.results.detectors | map(select(.impact=="High")) | length')
          FUZZ=$(echo $RESULT | jq -r '.fuzzing_result.passed // "null"')
          FUZZ_RUNS=$(echo $RESULT | jq -r '.fuzzing_result.runs // 0')

          echo "trust_score=$TRUST" >> $GITHUB_OUTPUT
          echo "high_findings=$HIGH" >> $GITHUB_OUTPUT
          echo "fuzz_passed=$FUZZ" >> $GITHUB_OUTPUT

          echo "## 🛡 SENTINEL Audit Report" >> $GITHUB_STEP_SUMMARY
          echo "| Metric | Value |" >> $GITHUB_STEP_SUMMARY
          echo "|--------|-------|" >> $GITHUB_STEP_SUMMARY
          echo "| Trust Score | $TRUST / 100 |" >> $GITHUB_STEP_SUMMARY
          echo "| High Findings | $HIGH |" >> $GITHUB_STEP_SUMMARY
          echo "| Fuzz Passed | $FUZZ ($FUZZ_RUNS runs) |" >> $GITHUB_STEP_SUMMARY

      - name: Enforce trust threshold
        if: \${{ steps.scan.outputs.trust_score < 50 }}
        run: |
          echo "❌ SENTINEL Trust Score below threshold (50). Blocking merge."
          exit 1

      - name: Block broken invariants
        if: \${{ steps.scan.outputs.fuzz_passed == 'false' }}
        run: |
          echo "❌ SENTINEL detected broken invariant via fuzzing. Blocking merge."
          exit 1`;

// ─── Tab: Compliance ──────────────────────────────────────────────────────────
function ComplianceTab({ report, address, onMintCert, certAvailable }: {
  report: string | null | undefined; address: string; onMintCert: () => void; certAvailable: boolean;
}) {
  const yaml = CI_YAML(window.location.origin);
  return (
    <div className="space-y-10">
      <div>
        <div className="flex items-center justify-between mb-4 pb-2 border-b border-border">
          <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-widest">
            <Scale className="w-3.5 h-3.5 text-amber-500" />MiCA Article 81 — Regulatory Risk Assessment
          </div>
          {report && <Button variant="outline" size="sm" onClick={() => dl(report, `mica_${address.slice(0,8)}.md`)}
            className="rounded-none font-mono text-xs border-amber-500/50 text-amber-500 hover:bg-amber-500/10 gap-1.5">
            <Download className="w-3.5 h-3.5" />Export (.md)
          </Button>}
        </div>
        {report
          ? <div className="border border-amber-500/20 p-6 prose prose-invert prose-amber max-w-none font-sans"><ReactMarkdown>{report}</ReactMarkdown></div>
          : <div className="flex items-center gap-3 p-8 border border-border text-muted-foreground"><Scale className="w-6 h-6 opacity-30" /><p className="text-sm">MiCA report unavailable.</p></div>}
      </div>

      <div className="border-t border-border pt-8">
        <div className="flex items-center gap-2 mb-4 text-xs text-muted-foreground uppercase tracking-widest">
          <GitBranch className="w-3.5 h-3.5 text-primary" />GitHub Actions — CI/CD Integration Template
        </div>
        <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
          Blocks merges when Trust Score &lt; 50 or a fuzzer breaks an invariant. Set <code className="text-primary">CONTRACT_ADDRESS</code> and <code className="text-primary">NETWORK</code> as repository variables.
        </p>
        <div className="border border-primary/30">
          <div className="bg-background px-4 py-2 border-b border-border flex items-center justify-between text-[10px] text-muted-foreground">
            <span className="text-primary font-bold">.github/workflows/sentinel.yml</span>
            <div className="flex gap-3">
              <button onClick={() => copy(yaml)} className="flex items-center gap-1 hover:text-primary transition-colors"><Copy className="w-3 h-3" />Copy</button>
              <button onClick={() => dl(yaml, "sentinel.yml")} className="flex items-center gap-1 hover:text-primary transition-colors"><Download className="w-3 h-3" />Download</button>
            </div>
          </div>
          <div className="bg-background/50 p-4 overflow-x-auto max-h-80 overflow-y-auto">
            <pre className="text-xs font-mono text-foreground/85 whitespace-pre">{yaml}</pre>
          </div>
        </div>
      </div>

      <div className="border-t border-border pt-8">
        <div className="flex items-center gap-2 mb-4 text-xs text-muted-foreground uppercase tracking-widest">
          <Medal className="w-3.5 h-3.5 text-amber-500" />MiCA Gold — NFT Audit Certificate
        </div>
        <div className="flex items-start gap-4 p-4 border border-amber-500/20 bg-amber-500/5">
          <Medal className="w-8 h-8 text-amber-500 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-bold text-amber-400 mb-1">Generate On-Chain Audit Certificate</p>
            <p className="text-xs text-muted-foreground leading-relaxed mb-3">
              OpenSea-compatible NFT metadata with Code Hash, Quantum Score, MiCA Status, Trust Score, Fuzz Results, and overall rating.
            </p>
            <Button onClick={onMintCert} disabled={!certAvailable}
              className="rounded-none font-mono text-xs bg-amber-500 hover:bg-amber-400 text-black font-bold uppercase tracking-wider gap-2 px-4">
              <Medal className="w-3.5 h-3.5" />
              {certAvailable ? "View & Download Audit Certificate" : "Run a scan to generate certificate"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Recent Gallery ───────────────────────────────────────────────────────────
function RecentGallery({ onSelect }: { onSelect: (a: string, n: SupportedNetwork) => void }) {
  const { data: recent, isLoading } = useGetRecentScans({ limit: 5 }, { query: { queryKey: getGetRecentScansQueryKey({ limit: 5 }), refetchOnWindowFocus: false } });
  if (isLoading) return <div className="w-full max-w-5xl mt-2"><div className="flex items-center gap-2 mb-3"><Clock className="w-4 h-4 text-muted-foreground" /><span className="text-xs text-muted-foreground uppercase tracking-widest">Recent Audits</span></div><div className="grid grid-cols-5 gap-2">{[...Array(5)].map((_, i) => <div key={i} className="h-20 bg-card border border-border animate-pulse" />)}</div></div>;
  if (!recent?.length) return null;
  return (
    <motion.div className="w-full max-w-5xl mt-2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
      <div className="flex items-center gap-2 mb-3"><Clock className="w-4 h-4 text-muted-foreground" /><span className="text-xs text-muted-foreground uppercase tracking-widest">Recent Audits</span></div>
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {(recent as RecentScan[]).map(scan => {
          const net = (scan.network ?? "ethereum-mainnet") as SupportedNetwork;
          const netCfg = NETWORKS.find(n => n.value === net);
          return (
            <button key={scan.id} onClick={() => onSelect(scan.address, net)}
              className={`group text-left p-3 bg-card border transition-all focus:outline-none ${scan.high_finding_count > 0 ? "border-destructive/50 hover:border-destructive" : scan.medium_finding_count > 0 ? "border-amber-500/40 hover:border-amber-500" : "border-border hover:border-primary"}`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-mono text-xs text-primary font-bold group-hover:underline">{shortAddr(scan.address)}</span>
                <span className="text-[9px] border border-border px-1 font-mono" style={{ color: netCfg?.color, borderColor: netCfg?.color + "60" }}>{netCfg?.short}</span>
              </div>
              <div className="flex gap-1 mb-1">
                {scan.high_finding_count > 0 && <span className="text-[10px] text-destructive font-bold">{scan.high_finding_count}H</span>}
                {scan.medium_finding_count > 0 && <span className="text-[10px] text-amber-500 font-bold">{scan.medium_finding_count}M</span>}
              </div>
              {(scan as RecentScan & { trust_score?: number }).trust_score != null && <div className="text-[10px] text-primary font-mono">TS: {(scan as RecentScan & { trust_score?: number }).trust_score}</div>}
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
  const [showCertModal, setShowCertModal] = useState(false);
  const liveInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanMutation = useScanContract();
  const form = useForm<z.infer<typeof scanSchema>>({
    resolver: zodResolver(scanSchema),
    defaultValues: { address: "", network: "ethereum-mainnet" },
  });

  const doLiveCheck = useCallback(async (address: string, network: string, impl: string, codeHash: string | null | undefined) => {
    setLiveStatus("checking");
    try {
      const p = new URLSearchParams({ addr: address, network });
      if (impl) p.set("stored_impl", impl);
      if (codeHash) p.set("stored_hash", codeHash);
      const r = await fetch(`/api/live-check?${p}`);
      if (!r.ok) { setLiveStatus("error"); return; }
      const d = await r.json() as LiveCheckResult;
      setLiveResult(d); setLiveStatus(d.status);
    } catch { setLiveStatus("error"); }
  }, []);

  const runScan = useCallback((address: string, network: SupportedNetwork = selectedNetwork) => {
    setScanResult(null); setLiveStatus(null); setLiveResult(null);
    if (liveInterval.current) clearInterval(liveInterval.current);
    setSelectedNetwork(network);
    form.setValue("address", address);
    form.setValue("network", network);
    scanMutation.mutate({ data: { address, network } }, {
      onSuccess: (data) => {
        setScanResult(data);
        doLiveCheck(data.address, data.network ?? network, data.implementation, data.code_hash);
        liveInterval.current = setInterval(() => doLiveCheck(data.address, data.network ?? network, data.implementation, data.code_hash), 60_000);
        const url = new URL(window.location.href);
        url.searchParams.set("addr", address); url.searchParams.set("network", network);
        window.history.replaceState({}, "", url.toString());
        queryClient.invalidateQueries({ queryKey: getGetRecentScansQueryKey({ limit: 5 }) });
      },
    });
  }, [form, scanMutation, selectedNetwork, doLiveCheck]);

  useEffect(() => () => { if (liveInterval.current) clearInterval(liveInterval.current); }, []);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const addr = p.get("addr"), net = p.get("network") as SupportedNetwork | null;
    if (addr && /^0x[a-fA-F0-9]{40}$/i.test(addr)) {
      const network = net && NETWORKS.some(n => n.value === net) ? net : "ethereum-mainnet";
      runScan(addr.toLowerCase(), network);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isScanning = scanMutation.isPending;
  const cert = scanResult?.certificate_metadata as CertificateMetadata | null | undefined;
  const fuzz = scanResult?.fuzzing_result as FuzzingResult | null | undefined;
  const netColor = NETWORKS.find(n => n.value === selectedNetwork)?.color ?? "#22c55e";

  return (
    <div className="min-h-screen w-full bg-background text-foreground font-mono flex flex-col items-center p-4 sm:p-8">
      <AnimatePresence>
        {showCertModal && cert && <CertificateModal cert={cert} onClose={() => setShowCertModal(false)} />}
      </AnimatePresence>

      {/* Header */}
      <header className="w-full max-w-5xl mb-10 mt-8 flex flex-col items-center text-center">
        <div className="flex items-center gap-3 mb-3 flex-wrap justify-center">
          <TerminalSquare className="w-8 h-8 text-primary" />
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-primary uppercase">
            THE SENTINEL: Enterprise Security &amp; Compliance Suite
          </h1>
          <div className="flex items-center gap-1 px-2 py-0.5 border border-amber-500/60 bg-amber-500/10 text-amber-400 text-[10px] font-mono font-bold uppercase tracking-widest">
            <Sparkles className="w-3 h-3" />ELITE 2026
          </div>
        </div>
        <p className="text-muted-foreground text-xs max-w-3xl leading-relaxed">
          Augmented Verification Engine · Slither · Foundry PoC · ERC-7265 · Certora CVL · ZK-Circuit · Oracle Stress-Test · 10K Fuzz Runs · Storage Collision · Forta · MiCA Art.81 · FIPS PQC · Live State-Sync
        </p>
        {/* Chain badges */}
        <div className="flex gap-2 mt-3 flex-wrap justify-center">
          {NETWORKS.map(n => (
            <span key={n.value} className="text-[9px] font-mono font-bold px-1.5 py-0.5 border"
              style={{ borderColor: n.color + "50", color: n.color, backgroundColor: n.color + "15" }}>
              {n.short}
            </span>
          ))}
        </div>
      </header>

      <main className="w-full max-w-5xl flex flex-col gap-6">
        {/* Scan Form */}
        <Card className="border-border bg-card" style={{ borderColor: netColor + "30" }}>
          <CardContent className="p-6">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(v => runScan(v.address.trim().toLowerCase(), v.network))} className="flex flex-col sm:flex-row gap-3 items-start">
                <FormField control={form.control} name="network" render={({ field }) => (
                  <FormItem className="w-full sm:w-52 shrink-0">
                    <Select value={field.value} onValueChange={v => { field.onChange(v); setSelectedNetwork(v as SupportedNetwork); }} disabled={isScanning}>
                      <SelectTrigger className="h-12 font-mono bg-background border-border rounded-none" style={{ borderColor: netColor + "50" }}>
                        <SelectValue /><ChevronDown className="w-4 h-4 opacity-50" />
                      </SelectTrigger>
                      <SelectContent className="font-mono rounded-none">
                        {NETWORKS.map(n => (
                          <SelectItem key={n.value} value={n.value} className="rounded-none">
                            <div className="flex items-center gap-2">
                              <span className="text-[9px] font-bold px-1 border" style={{ color: n.color, borderColor: n.color + "60" }}>{n.short}</span>
                              {n.label}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={form.control} name="address" render={({ field }) => (
                  <FormItem className="flex-1 w-full">
                    <FormControl>
                      <div className="relative">
                        <Shield className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                        <Input placeholder="0x..." className="pl-10 font-mono bg-background border-border h-12 rounded-none" {...field} disabled={isScanning} />
                      </div>
                    </FormControl>
                    <FormMessage className="text-destructive font-mono text-xs mt-2" />
                  </FormItem>
                )} />
                <Button type="submit" disabled={isScanning}
                  className="h-12 px-8 font-bold uppercase tracking-wider w-full sm:w-auto rounded-none"
                  style={{ backgroundColor: netColor, color: "#000" }}>
                  {isScanning ? "Scanning…" : "Initialize Scan"}
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>

        {!isScanning && !scanResult && <RecentGallery onSelect={runScan} />}

        <AnimatePresence mode="wait">
          {isScanning && (
            <motion.div key="loading" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
              className="flex flex-col items-center p-12 border border-border bg-card/50">
              <div className="w-full max-w-md space-y-5">
                <div className="flex justify-between text-xs uppercase" style={{ color: netColor }}>
                  <span>SENTINEL Verification Suite</span>
                  <span className="animate-pulse">Processing</span>
                </div>
                <div className="h-1.5 w-full bg-background border border-border overflow-hidden">
                  <motion.div className="h-full" style={{ backgroundColor: netColor }}
                    initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ duration: 110, ease: "linear" }} />
                </div>
                <div className="space-y-1.5 text-xs text-muted-foreground font-mono">
                  {([
                    [0.5,  `> Routing to ${NETWORKS.find(n => n.value === selectedNetwork)?.label} (L${["ethereum-mainnet","base-mainnet","polygon-mainnet"].includes(selectedNetwork) ? ["ethereum-mainnet"].includes(selectedNetwork) ? "1" : "2" : "2"})…`],
                    [2,    "> Resolving proxy implementation via EIP-1967…"],
                    [5,    "> Fetching verified source from Etherscan V2…"],
                    [9,    "> Running Slither static analysis engine…"],
                    [13,   "> Extracting storage layout (solc --storage-layout)…"],
                    [17,   "> Scanning for ZK-circuit patterns (Circom/Noir/Halo2)…"],
                    [21,   "> Detecting price oracle dependencies…"],
                    [25,   "> Simulating 90% flash loan price collapse…"],
                    [30,   "> Generating Foundry PoC for High-severity findings…"],
                    [36,   "> Generating Fuzzing Harness from invariants (Claude)…"],
                    [42,   "> Executing 10,000 Randomized Fuzzing Runs (forge test)…"],
                    [55,   "> Analyzing ERC-7265 invariants + Certora CVL specs…"],
                    [62,   "> Assessing ZK-Circuit constancy (under-constrained patterns)…"],
                    [68,   "> Scripting Forta runtime monitoring bot…"],
                    [72,   "> Verifying Storage Slot Integrity against previous deployment…"],
                    [76,   "> Comparing live bytecode against scan snapshot…"],
                    [80,   "> Running MiCA Article 81 regulatory assessment…"],
                    [85,   "> Computing FIPS PQC score (ML-DSA / ML-KEM)…"],
                    [90,   "> Finalizing MiCA Gold Certification metadata…"],
                    [95,   "> Minting audit certificate (NFT metadata)…"],
                    [100,  "> Computing Trust Score & generating Verified Proof…"],
                    [104,  "> ✦ SENTINEL READY."],
                  ] as [number, string][]).map(([delay, text]) => (
                    <motion.p key={text} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Number(delay) }}
                      className={text.includes("SENTINEL READY") ? "font-bold" : ""}
                      style={text.includes("SENTINEL READY") ? { color: netColor } : undefined}>{text}</motion.p>
                  ))}
                </div>
              </div>
            </motion.div>
          )}

          {!isScanning && scanMutation.isError && (
            <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              className="p-6 border border-destructive bg-destructive/10 text-destructive text-sm">
              <div className="flex items-center gap-2 font-bold mb-2"><ShieldAlert className="w-5 h-5" />SCAN FAILED</div>
              <p>{(scanMutation.error as { error?: string })?.error ?? "Unknown error"}</p>
            </motion.div>
          )}

          {!isScanning && scanResult && (
            <motion.div key="results" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-6">
              <StateOutdatedBanner lr={liveResult} />

              {/* Result Header */}
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-2 flex-wrap">
                  {scanResult.cached ? <><Database className="w-3.5 h-3.5 text-primary" /><span className="text-xs text-primary">Cached</span></> : <><Zap className="w-3.5 h-3.5 text-primary" /><span className="text-xs text-primary">Live scan</span></>}
                  {scanResult.created_at && <span className="text-xs text-muted-foreground">· {timeAgo(scanResult.created_at)}</span>}
                  <LiveBadge status={liveStatus} />
                  {/* Network badge */}
                  {(() => { const n = NETWORKS.find(x => x.value === scanResult.network); return n ? <span className="text-[9px] font-mono font-bold px-1.5 py-1 border" style={{ color: n.color, borderColor: n.color + "60" }}>{n.short}</span> : null; })()}
                  {fuzz?.ran && fuzz.passed === true && <span className="flex items-center gap-1 px-2 py-1 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold uppercase"><Shuffle className="w-3 h-3" />FUZZ PASSED</span>}
                  {fuzz?.ran && fuzz.passed === false && <span className="flex items-center gap-1 px-2 py-1 border border-destructive/50 bg-destructive/10 text-destructive text-[10px] font-mono font-bold uppercase"><XCircle className="w-3 h-3" />INVARIANT BROKEN</span>}
                  {scanResult.poc_verified === true && <span className="flex items-center gap-1 px-2 py-1 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold uppercase"><CheckCircle2 className="w-3 h-3" />PoC Verified</span>}
                  {(scanResult.storage_collision_report as StorageCollisionReport | null | undefined)?.hasCollisions && <span className="flex items-center gap-1 px-2 py-1 border border-destructive/50 bg-destructive/10 text-destructive text-[10px] font-mono font-bold uppercase"><HardDrive className="w-3 h-3" />STORAGE COLLISION</span>}
                  {scanResult.zk_keywords && (scanResult.zk_keywords as string[]).length > 0 && <span className="flex items-center gap-1 px-2 py-1 border border-purple-500/50 bg-purple-500/10 text-purple-400 text-[10px] font-mono font-bold uppercase"><Cpu className="w-3 h-3" />ZK CIRCUIT</span>}
                </div>
                <div className="flex items-center gap-2">
                  {cert && <Button variant="outline" size="sm" onClick={() => setShowCertModal(true)}
                    className="rounded-none font-mono text-[10px] border-amber-500/60 text-amber-400 hover:bg-amber-500/10 gap-1 h-7 px-2 font-bold uppercase tracking-wider">
                    <Medal className="w-3 h-3" />Mint Audit Certificate (NFT)
                  </Button>}
                  <button onClick={() => {
                    const { address, network } = form.getValues();
                    if (address) copy(`${window.location.origin}${window.location.pathname}?addr=${address}&network=${network}`);
                  }} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors">
                    <Link className="w-3.5 h-3.5" />Permalink
                  </button>
                </div>
              </div>

              {/* 4-col metrics grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="border-border bg-card rounded-none">
                  <CardContent className="p-5">
                    <h3 className="text-xs text-muted-foreground uppercase tracking-widest mb-4 border-b border-border pb-2">Target</h3>
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Network</span>
                        {(() => { const n = NETWORKS.find(x => x.value === scanResult.network); return <span className="font-bold font-mono" style={{ color: n?.color }}>{n?.label ?? scanResult.network}</span>; })()}
                      </div>
                      <div className="flex justify-between items-start gap-1"><span className="text-muted-foreground shrink-0">Proxy</span><span className="break-all font-mono text-[10px] text-right">{shortAddr(scanResult.address)}</span></div>
                      {scanResult.implementation !== scanResult.address && <div className="flex justify-between items-start gap-1"><span className="text-muted-foreground shrink-0">Impl</span><span className="break-all font-mono text-[10px] text-right">{shortAddr(scanResult.implementation)}</span></div>}
                      {scanResult.code_hash && <div className="flex justify-between items-start gap-1"><span className="text-muted-foreground shrink-0">Hash</span><span className="font-mono text-[10px] text-blue-400">{scanResult.code_hash.slice(0, 10)}…</span></div>}
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-border bg-card rounded-none">
                  <CardContent className="p-5">
                    <h3 className="text-xs text-muted-foreground uppercase tracking-widest mb-4 border-b border-border pb-2">Risk Summary</h3>
                    <div className="space-y-1.5">
                      {(["High", "Medium", "Low", "Informational"] as const).map(impact => {
                        const count = scanResult.slither_raw?.results?.detectors?.filter(d => d.impact === impact).length ?? 0;
                        if (!count && !["High", "Medium"].includes(impact)) return null;
                        return <div key={impact} className="flex justify-between text-xs">
                          <span className="text-muted-foreground">{impact}</span>
                          <span className={`font-bold font-mono ${impact === "High" && count > 0 ? "text-destructive" : impact === "Medium" && count > 0 ? "text-amber-500" : "text-muted-foreground"}`}>{count}</span>
                        </div>;
                      })}
                      <div className="pt-2 border-t border-border space-y-1 text-[10px]">
                        {fuzz?.ran && fuzz.passed === true && <div className="text-emerald-400 font-bold flex items-center gap-1"><Shuffle className="w-2.5 h-2.5" />Fuzz {fuzz.runs?.toLocaleString()} runs PASS</div>}
                        {fuzz?.ran && fuzz.passed === false && <div className="text-destructive font-bold flex items-center gap-1"><Shuffle className="w-2.5 h-2.5" />Invariant BROKEN</div>}
                        {scanResult.exploit_poc && <div className="text-destructive font-bold flex items-center gap-1"><FileCode2 className="w-2.5 h-2.5" />PoC Available</div>}
                        {(scanResult.oracle_analysis as OracleAnalysis | null)?.flashLoanRisk !== "none" && (scanResult.oracle_analysis as OracleAnalysis | null) && <div className="text-amber-400 font-bold flex items-center gap-1"><TrendingDown className="w-2.5 h-2.5" />Flash Loan: {(scanResult.oracle_analysis as OracleAnalysis).flashLoanRisk}</div>}
                        {(scanResult.storage_collision_report as StorageCollisionReport | null | undefined)?.hasCollisions && <div className="text-destructive font-bold flex items-center gap-1"><HardDrive className="w-2.5 h-2.5" />Storage Collision!</div>}
                        {scanResult.mica_report && <div className="text-amber-400 font-bold flex items-center gap-1"><Scale className="w-2.5 h-2.5" />MiCA Assessed</div>}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <TrustScore score={scanResult.trust_score} result={scanResult} />
                {scanResult.quantum_score != null
                  ? <QuantumGauge score={scanResult.quantum_score} />
                  : <Card className="border-border bg-card rounded-none"><CardContent className="p-5 flex items-center justify-center h-full"><span className="text-xs text-muted-foreground">Quantum N/A</span></CardContent></Card>}
              </div>

              {/* 7-Tab Results Panel */}
              <Tabs defaultValue="findings" className="w-full">
                <TabsList className="w-full justify-start rounded-none bg-card border border-border h-auto p-0 flex-wrap">
                  {[
                    { value: "findings",       label: "Findings",       icon: AlertTriangle },
                    { value: "storage",        label: "Storage",        icon: HardDrive    },
                    { value: "oracle",         label: "Oracle DeFi",    icon: TrendingDown },
                    { value: "active-defense", label: "Active Defense", icon: Shuffle      },
                    { value: "exploit-poc",    label: "Exploit PoC",    icon: FileCode2    },
                    { value: "audit-report",   label: "Verified Proof", icon: BarChart3    },
                    { value: "compliance",     label: "Compliance",     icon: Scale        },
                  ].map(({ value, label, icon: Icon }) => (
                    <TabsTrigger key={value} value={value}
                      className="rounded-none border-r border-border px-3 py-3 text-xs uppercase tracking-wider font-mono data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=inactive]:text-muted-foreground h-auto">
                      <Icon className="w-3.5 h-3.5 mr-1.5" />{label}
                    </TabsTrigger>
                  ))}
                </TabsList>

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
                            <AccordionItem key={i} value={`f-${i}`} className="border-border">
                              <AccordionTrigger className="hover:no-underline hover:bg-muted/50 px-2 py-3">
                                <div className="flex items-center gap-4 text-left">
                                  <Badge variant="outline" className={`rounded-none font-mono text-xs uppercase ${bc}`}>{det.impact}</Badge>
                                  <span className="font-bold text-sm">{det.check}</span>
                                </div>
                              </AccordionTrigger>
                              <AccordionContent className="px-2 pt-2 pb-4 text-sm text-muted-foreground">
                                <p className="mb-4 text-foreground/80 leading-relaxed">{det.description}</p>
                                {det.elements?.length > 0 && <div className="bg-background p-4 border border-border space-y-1">
                                  <span className="text-xs uppercase text-primary">Elements</span>
                                  {det.elements.map((el, j) => <div key={j} className="text-xs font-mono break-all">- {el.name}{el.source_mapping?.filename_short && <span className="text-muted-foreground ml-2">({el.source_mapping.filename_short}:{(el.source_mapping.lines as number[] | undefined)?.join(",")})</span>}</div>)}
                                </div>}
                              </AccordionContent>
                            </AccordionItem>
                          );
                        })}
                      </Accordion>
                    </div>
                  ) : <p className="text-sm text-muted-foreground py-4">No findings.</p>}
                  {scanResult.high_risk_snippets?.length > 0 && (
                    <div className="border border-destructive/50 relative overflow-hidden">
                      <div className="absolute top-0 left-0 w-1 h-full bg-destructive" />
                      <div className="p-6">
                        <h3 className="text-sm text-destructive uppercase tracking-widest mb-4 border-b border-border pb-2">High Risk Snippets</h3>
                        <div className="space-y-4">
                          {scanResult.high_risk_snippets.map((snip, i) => (
                            <div key={i} className="border border-border">
                              <div className="bg-background px-4 py-2 border-b border-border flex justify-between text-xs flex-wrap gap-2">
                                <div className="flex items-center gap-2"><span className="text-primary font-bold">{snip.type} / {snip.function}</span><span className="text-muted-foreground">{snip.file}:{snip.line_start}</span></div>
                                {scanResult.exploit_poc && <Button variant="outline" size="sm" onClick={() => dl(scanResult.exploit_poc!, `exploit_${scanResult.address.slice(0,8)}.t.sol`)} className="rounded-none font-mono text-[10px] border-destructive/50 text-destructive hover:bg-destructive/10 gap-1 h-7 px-2"><Download className="w-3 h-3" />PoC (.sol)</Button>}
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

                <TabsContent value="storage" className="mt-0 border border-t-0 border-border p-6">
                  <div className="flex items-center gap-2 mb-6 text-xs text-muted-foreground uppercase tracking-widest border-b border-border pb-3">
                    <HardDrive className="w-3.5 h-3.5 text-amber-500" />Proxy Storage Slot Collision Analysis<Fingerprint className="w-3.5 h-3.5 ml-1 opacity-40" />
                  </div>
                  <StorageSafetyTab report={scanResult.storage_collision_report as StorageCollisionReport | null | undefined} />
                </TabsContent>

                <TabsContent value="oracle" className="mt-0 border border-t-0 border-border p-6">
                  <OracleTab oracle={scanResult.oracle_analysis as OracleAnalysis | null | undefined} />
                </TabsContent>

                <TabsContent value="active-defense" className="mt-0 border border-t-0 border-border p-6">
                  <ActiveDefenseTab result={scanResult} />
                </TabsContent>

                <TabsContent value="exploit-poc" className="mt-0 border border-t-0 border-border p-6">
                  <ExploitPoCTab poc={scanResult.exploit_poc} pocVerified={scanResult.poc_verified} address={scanResult.address} />
                </TabsContent>

                <TabsContent value="audit-report" className="mt-0 border border-t-0 border-border p-6">
                  <VerifiedProofTab report={scanResult.security_report} />
                </TabsContent>

                <TabsContent value="compliance" className="mt-0 border border-t-0 border-border p-6">
                  <ComplianceTab report={scanResult.mica_report} address={scanResult.address} onMintCert={() => setShowCertModal(true)} certAvailable={!!cert} />
                </TabsContent>
              </Tabs>

              {/* Legal Disclaimer */}
              <div className="border border-border/40 p-4 text-[10px] text-muted-foreground font-mono leading-relaxed">
                <p className="font-bold text-muted-foreground/60 uppercase tracking-widest mb-1.5">Legal & Compliance Disclaimer</p>
                <p>THE SENTINEL is an <strong>Augmented Verification Engine</strong> for professional security researchers. Static analysis, AI-generated PoCs, ZK-circuit assessments, storage layout analysis, automated fuzzing results, and MiCA reports are automated tools subject to false positives and model hallucinations. Results require expert review before use in any professional engagement. Fuzzing harnesses are AI-generated and may not compile for all contracts. MiCA assessments are informational only. NFT certificate metadata is not a legal instrument. Supported chains: ETH · BASE · POL · ARB · OP via Etherscan V2 API.</p>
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
