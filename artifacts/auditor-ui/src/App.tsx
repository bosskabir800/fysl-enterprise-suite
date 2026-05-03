import { useState, useEffect, useCallback } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  useScanContract,
  useGetRecentScans,
  getGetRecentScansQueryKey,
} from "@workspace/api-client-react";
import { ScanResult, RecentScan } from "@workspace/api-client-react/src/generated/api.schemas";
import {
  Shield,
  ShieldAlert,
  TerminalSquare,
  AlertTriangle,
  Clock,
  Link,
  Database,
  Zap,
  Atom,
  ChevronDown,
  Download,
  ShieldCheck,
  ShieldOff,
  Activity,
  FileCode2,
  FlaskConical,
  CheckCircle2,
  XCircle,
  Info,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

// ─── Helpers ──────────────────────────────────────────────────────────────────

function shortAddr(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function downloadSol(code: string, filename: string) {
  const blob = new Blob([code], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Quantum Score Gauge ──────────────────────────────────────────────────────

function QuantumGauge({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  let color = "#ef4444";
  let label = "CRITICAL";
  let badgeClass = "bg-destructive/20 text-destructive border-destructive";
  if (clamped >= 90) { color = "#22c55e"; label = "EXCELLENT"; badgeClass = "bg-emerald-500/20 text-emerald-400 border-emerald-500"; }
  else if (clamped >= 75) { color = "#3b82f6"; label = "GOOD"; badgeClass = "bg-blue-500/20 text-blue-400 border-blue-500"; }
  else if (clamped >= 51) { color = "#a855f7"; label = "MODERATE"; badgeClass = "bg-purple-500/20 text-purple-400 border-purple-500"; }
  else if (clamped >= 26) { color = "#f97316"; label = "POOR"; badgeClass = "bg-orange-500/20 text-orange-400 border-orange-500"; }

  return (
    <Card className="border-border bg-card rounded-none" data-testid="quantum-gauge">
      <CardContent className="p-6">
        <div className="flex items-center gap-2 mb-5 border-b border-border pb-2">
          <Atom className="w-4 h-4 text-blue-400" />
          <h3 className="text-sm text-muted-foreground uppercase tracking-widest">Quantum Resistance</h3>
        </div>
        <div className="flex flex-col items-center gap-4">
          <div className="relative w-36 h-36">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r={radius} fill="none" stroke="hsl(var(--border))" strokeWidth="10" />
              <motion.circle
                cx="60" cy="60" r={radius} fill="none" stroke={color}
                strokeWidth="10" strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset: offset }}
                transition={{ duration: 1.2, ease: "easeOut" }}
                style={{ filter: `drop-shadow(0 0 6px ${color})` }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <motion.span className="text-3xl font-bold font-mono" style={{ color }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>
                {clamped}
              </motion.span>
              <span className="text-[10px] text-muted-foreground uppercase tracking-widest">/ 100</span>
            </div>
          </div>
          <Badge variant="outline" className={`rounded-none font-mono text-xs uppercase px-3 py-1 ${badgeClass}`}>
            PQC {label}
          </Badge>
          <div className="w-full space-y-1 text-[10px] text-muted-foreground font-mono">
            {[
              { range: "90-100", label: "EXCELLENT", color: "text-emerald-400" },
              { range: "75-89", label: "GOOD", color: "text-blue-400" },
              { range: "51-74", label: "MODERATE", color: "text-purple-400" },
              { range: "26-50", label: "POOR", color: "text-orange-400" },
              { range: "0-25", label: "CRITICAL", color: "text-destructive" },
            ].map(({ range, label: l, color: c }) => (
              <div key={range} className="flex justify-between">
                <span className={c}>{range}</span><span>{l}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-border text-[10px] text-muted-foreground space-y-1">
          <p className="font-bold text-blue-400 uppercase tracking-widest">NIST FIPS PQC Standards</p>
          <p>FIPS 204 (ML-DSA) — Digital Signatures</p>
          <p>FIPS 203 (ML-KEM) — Key Encapsulation</p>
        </div>
      </CardContent>
    </Card>
  );
}

function PQCBadge({ score }: { score: number | null | undefined }) {
  if (score == null) return null;
  const compliant = score >= 75;
  return (
    <div className={`flex items-center gap-1.5 px-2 py-1 border text-[10px] font-mono font-bold uppercase tracking-widest ${compliant ? "border-blue-500/50 bg-blue-500/10 text-blue-400" : "border-orange-500/50 bg-orange-500/10 text-orange-400"}`} data-testid="pqc-badge">
      <Atom className="w-3 h-3" />
      {compliant ? "PQC Compliant" : "PQC Non-Compliant"}
    </div>
  );
}

// ─── Recent Audits Gallery ────────────────────────────────────────────────────

function RecentAuditsGallery({ onSelect }: { onSelect: (addr: string, network: SupportedNetwork) => void }) {
  const { data: recent, isLoading } = useGetRecentScans(
    { limit: 5 },
    { query: { queryKey: getGetRecentScansQueryKey({ limit: 5 }), refetchOnWindowFocus: false } }
  );

  if (isLoading) return (
    <div className="w-full max-w-5xl mt-2">
      <div className="flex items-center gap-2 mb-3"><Clock className="w-4 h-4 text-muted-foreground" /><span className="text-xs text-muted-foreground uppercase tracking-widest">Recent Audits</span></div>
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">{[...Array(5)].map((_, i) => <div key={i} className="h-24 bg-card border border-border animate-pulse" />)}</div>
    </div>
  );

  if (!recent || recent.length === 0) return null;

  return (
    <motion.div className="w-full max-w-5xl mt-2" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
      <div className="flex items-center gap-2 mb-3"><Clock className="w-4 h-4 text-muted-foreground" /><span className="text-xs text-muted-foreground uppercase tracking-widest">Recent Audits</span></div>
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {(recent as RecentScan[]).map((scan) => {
          const hasHigh = scan.high_finding_count > 0;
          const hasMed = scan.medium_finding_count > 0;
          const riskColor = hasHigh ? "border-destructive/50 hover:border-destructive" : hasMed ? "border-amber-500/40 hover:border-amber-500" : "border-border hover:border-primary";
          const net = (scan.network ?? "ethereum-mainnet") as SupportedNetwork;
          const netShort = NETWORKS.find((n) => n.value === net)?.short ?? "ETH";
          return (
            <button key={scan.id} onClick={() => onSelect(scan.address, net)}
              className={`group text-left p-3 bg-card border ${riskColor} transition-all duration-150 focus:outline-none focus:ring-1 focus:ring-primary`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-mono text-xs text-primary font-bold group-hover:underline">{shortAddr(scan.address)}</span>
                <span className="text-[9px] text-muted-foreground border border-border px-1">{netShort}</span>
              </div>
              <div className="flex gap-1 flex-wrap mb-1">
                {scan.high_finding_count > 0 && <span className="text-[10px] text-destructive font-bold">{scan.high_finding_count}H</span>}
                {scan.medium_finding_count > 0 && <span className="text-[10px] text-amber-500 font-bold">{scan.medium_finding_count}M</span>}
                {scan.snippet_count > 0 && <span className="text-[10px] text-muted-foreground">{scan.snippet_count} snips</span>}
              </div>
              {scan.quantum_score != null && <div className="text-[10px] text-blue-400 font-mono">QS: {scan.quantum_score}</div>}
              <div className="text-[10px] text-muted-foreground">{timeAgo(scan.created_at)}</div>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}

// ─── Active Defense Tab ───────────────────────────────────────────────────────

type InvariantsResult = NonNullable<ScanResult["invariants_result"]>;
type Invariant = NonNullable<InvariantsResult["invariants"]>[number];

function ActiveDefenseTab({ result }: { result: ScanResult }) {
  const inv = result.invariants_result;

  const severityIcon = (s: Invariant["severity"]) => {
    if (s === "critical" || s === "high") return <XCircle className="w-3.5 h-3.5 text-destructive shrink-0" />;
    if (s === "medium") return <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
    return <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />;
  };

  const typeBadgeClass = (t: Invariant["type"]) => {
    const map: Record<string, string> = {
      "erc-7265": "border-emerald-500/50 bg-emerald-500/10 text-emerald-400",
      "rate-limit": "border-blue-500/50 bg-blue-500/10 text-blue-400",
      "supply-cap": "border-purple-500/50 bg-purple-500/10 text-purple-400",
      "access-control": "border-amber-500/50 bg-amber-500/10 text-amber-500",
      "tvl-guard": "border-orange-500/50 bg-orange-500/10 text-orange-400",
      custom: "border-border bg-muted text-muted-foreground",
    };
    return map[t] ?? map.custom;
  };

  if (!inv) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
        <Activity className="w-10 h-10 mb-3 opacity-30" />
        <p className="text-sm">No invariant analysis available for this scan.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Circuit Breaker Status Banner */}
      <div className={`flex items-center gap-3 p-4 border ${inv.hasCircuitBreaker ? "border-emerald-500/40 bg-emerald-500/5" : "border-destructive/40 bg-destructive/5"}`}>
        {inv.hasCircuitBreaker
          ? <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
          : <ShieldOff className="w-5 h-5 text-destructive shrink-0" />}
        <div>
          <p className={`text-sm font-bold ${inv.hasCircuitBreaker ? "text-emerald-400" : "text-destructive"}`}>
            {inv.hasCircuitBreaker ? "Active Defense Detected" : "No Active Defense Mechanisms Found"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {inv.erc7265Detected && "ERC-7265 Circuit Breaker detected. "}
            {inv.rateLimitDetected && "Rate-limiting / cooldown logic detected. "}
            {!inv.hasCircuitBreaker && "Contract has no fail-safe mechanism. High TVL exposure without a circuit breaker is a critical risk."}
          </p>
        </div>
      </div>

      {/* ERC-7265 / Rate-limit chips */}
      <div className="flex gap-2 flex-wrap">
        <div className={`flex items-center gap-1.5 px-2 py-1 border text-[10px] font-mono font-bold uppercase ${inv.erc7265Detected ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400" : "border-border text-muted-foreground"}`}>
          {inv.erc7265Detected ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
          ERC-7265 Circuit Breaker
        </div>
        <div className={`flex items-center gap-1.5 px-2 py-1 border text-[10px] font-mono font-bold uppercase ${inv.rateLimitDetected ? "border-blue-500/50 bg-blue-500/10 text-blue-400" : "border-border text-muted-foreground"}`}>
          {inv.rateLimitDetected ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
          Rate Limiting
        </div>
      </div>

      {/* Provable Invariants */}
      {inv.invariants && inv.invariants.length > 0 ? (
        <div>
          <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground uppercase tracking-widest">
            <FlaskConical className="w-3.5 h-3.5" />
            Provable Invariants ({inv.invariants.length})
          </div>
          <div className="space-y-2">
            {inv.invariants.map((inv_item, i) => (
              <div key={i} className="flex items-start gap-3 p-3 border border-border bg-background">
                {severityIcon(inv_item.severity)}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="text-sm font-bold text-foreground">{inv_item.name}</span>
                    <Badge variant="outline" className={`rounded-none font-mono text-[10px] uppercase px-1.5 py-0 ${typeBadgeClass(inv_item.type)}`}>
                      {inv_item.type}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground font-mono leading-relaxed">
                    "{inv_item.description}"
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground text-center py-4">No provable invariants identified.</p>
      )}
    </div>
  );
}

// ─── Exploit PoC Tab ──────────────────────────────────────────────────────────

function ExploitPoCTab({ poc, address }: { poc: string | null | undefined; address: string }) {
  if (!poc) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
        <FileCode2 className="w-10 h-10 mb-3 opacity-30" />
        <p className="text-sm">No High-severity findings — exploit PoC was not generated.</p>
        <p className="text-xs mt-1">Only contracts with High-impact Slither detectors trigger PoC generation.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-widest">
          <FileCode2 className="w-3.5 h-3.5 text-destructive" />
          Foundry Exploit PoC — auto-generated for High-severity findings
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => downloadSol(poc, `exploit_${address.slice(0, 8)}.t.sol`)}
          className="rounded-none font-mono text-xs border-primary/50 text-primary hover:bg-primary/10 gap-1.5"
          data-testid="button-download-poc-tab"
        >
          <Download className="w-3.5 h-3.5" />
          Download .sol
        </Button>
      </div>
      <div className="border border-border">
        <div className="bg-background px-4 py-2 border-b border-border flex justify-between items-center text-[10px] text-muted-foreground">
          <span className="text-primary font-bold">ExploitTest.t.sol</span>
          <span>Foundry / forge-std</span>
        </div>
        <div className="bg-background/50 p-4 overflow-x-auto max-h-[600px] overflow-y-auto">
          <pre className="text-xs font-mono text-foreground/90 whitespace-pre">{poc}</pre>
        </div>
      </div>
    </div>
  );
}

// ─── Main App Content ─────────────────────────────────────────────────────────

function AppContent() {
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [selectedNetwork, setSelectedNetwork] = useState<SupportedNetwork>("ethereum-mainnet");

  const scanMutation = useScanContract();

  const form = useForm<z.infer<typeof scanSchema>>({
    resolver: zodResolver(scanSchema),
    defaultValues: { address: "", network: "ethereum-mainnet" },
  });

  const runScan = useCallback(
    (address: string, network: SupportedNetwork = selectedNetwork) => {
      setScanResult(null);
      setSelectedNetwork(network);
      form.setValue("address", address);
      form.setValue("network", network);
      scanMutation.mutate(
        { data: { address, network } },
        {
          onSuccess: (data) => {
            setScanResult(data);
            const url = new URL(window.location.href);
            url.searchParams.set("addr", address);
            url.searchParams.set("network", network);
            window.history.replaceState({}, "", url.toString());
            queryClient.invalidateQueries({ queryKey: getGetRecentScansQueryKey({ limit: 5 }) });
          },
        }
      );
    },
    [form, scanMutation, selectedNetwork]
  );

  const onSubmit = (values: z.infer<typeof scanSchema>) => {
    runScan(values.address.trim().toLowerCase(), values.network);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const addr = params.get("addr");
    const net = params.get("network") as SupportedNetwork | null;
    if (addr && /^0x[a-fA-F0-9]{40}$/i.test(addr)) {
      const network =
        net && ["ethereum-mainnet", "base-mainnet", "polygon-mainnet"].includes(net)
          ? net
          : "ethereum-mainnet";
      runScan(addr.toLowerCase(), network);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isScanning = scanMutation.isPending;

  const copyPermalink = () => {
    const addr = form.getValues("address");
    const net = form.getValues("network");
    if (addr) {
      const base = window.location.origin + window.location.pathname;
      navigator.clipboard.writeText(`${base}?addr=${addr}&network=${net}`);
    }
  };

  return (
    <div className="min-h-screen w-full bg-background text-foreground font-mono flex flex-col items-center p-4 sm:p-8">
      {/* Header */}
      <header className="w-full max-w-5xl mb-10 mt-8 flex flex-col items-center justify-center text-center">
        <div className="flex items-center gap-3 mb-4">
          <TerminalSquare className="w-8 h-8 text-primary" />
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-primary uppercase">
            SECURITY_AUDITOR_TERMINAL
          </h1>
        </div>
        <p className="text-muted-foreground text-sm max-w-xl">
          Multi-chain smart contract security co-pilot — Slither static analysis, Foundry PoC generation, ERC-7265 invariant testing, and FIPS PQC assessment.
        </p>
      </header>

      <main className="w-full max-w-5xl flex flex-col gap-6">

        {/* Scan Form */}
        <Card className="border-border bg-card shadow-lg">
          <CardContent className="p-6">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col sm:flex-row gap-3 items-start">
                <FormField
                  control={form.control}
                  name="network"
                  render={({ field }) => (
                    <FormItem className="w-full sm:w-48 shrink-0">
                      <Select value={field.value} onValueChange={(val) => { field.onChange(val); setSelectedNetwork(val as SupportedNetwork); }} disabled={isScanning}>
                        <SelectTrigger className="h-12 font-mono bg-background border-border text-foreground focus:ring-primary rounded-none" data-testid="select-network">
                          <SelectValue /><ChevronDown className="w-4 h-4 opacity-50" />
                        </SelectTrigger>
                        <SelectContent className="font-mono rounded-none">
                          {NETWORKS.map((n) => <SelectItem key={n.value} value={n.value} className="rounded-none">{n.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="address"
                  render={({ field }) => (
                    <FormItem className="flex-1 w-full">
                      <FormControl>
                        <div className="relative">
                          <Shield className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                          <Input placeholder="0x..." className="pl-10 font-mono bg-background border-border text-foreground focus-visible:ring-primary h-12 rounded-none" {...field} disabled={isScanning} data-testid="input-address" />
                        </div>
                      </FormControl>
                      <FormMessage data-testid="error-address" className="text-destructive font-mono text-xs mt-2" />
                    </FormItem>
                  )}
                />
                <Button type="submit" disabled={isScanning} className="h-12 px-8 font-bold uppercase tracking-wider bg-primary text-primary-foreground hover:bg-primary/80 w-full sm:w-auto rounded-none" data-testid="button-scan">
                  {isScanning ? "Scanning..." : "Initialize Scan"}
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>

        {/* Recent Gallery */}
        {!isScanning && !scanResult && (
          <RecentAuditsGallery onSelect={(addr, net) => runScan(addr, net)} />
        )}

        {/* Loading / Error / Results */}
        <AnimatePresence mode="wait">
          {isScanning && (
            <motion.div key="loading" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
              className="flex flex-col items-center justify-center p-12 border border-border bg-card/50">
              <div className="w-full max-w-md space-y-6">
                <div className="flex justify-between text-xs text-primary uppercase">
                  <span>Security Co-Pilot</span>
                  <span className="animate-pulse">Processing</span>
                </div>
                <div className="h-2 w-full bg-background border border-border overflow-hidden">
                  <motion.div className="h-full bg-primary" initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ duration: 55, ease: "linear" }} />
                </div>
                <div className="space-y-2 text-xs text-muted-foreground font-mono">
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>&gt; Resolving proxy on {NETWORKS.find(n => n.value === selectedNetwork)?.label}...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2 }}>&gt; Fetching verified source via Etherscan V2...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 5 }}>&gt; Performing Symbolic Execution simulation...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 12 }}>&gt; Running Slither static analysis...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 18 }}>&gt; Generating Foundry PoC for High-severity findings...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 25 }}>&gt; Analyzing ERC-7265 circuit breaker &amp; invariants...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 32 }}>&gt; Verifying EIP-7702 Signature Agility compatibility...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 40 }}>&gt; Generating FIPS PQC threat assessment (ML-DSA / ML-KEM)...</motion.p>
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

              {/* Header bar */}
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-3 flex-wrap">
                  {scanResult.cached
                    ? <><Database className="w-3.5 h-3.5 text-primary" /><span className="text-xs text-primary">Served from cache</span>{scanResult.created_at && <span className="text-xs text-muted-foreground">· scanned {timeAgo(scanResult.created_at)}</span>}</>
                    : <><Zap className="w-3.5 h-3.5 text-primary" /><span className="text-xs text-primary">Live scan complete</span>{scanResult.created_at && <span className="text-xs text-muted-foreground">· {new Date(scanResult.created_at).toLocaleTimeString()}</span>}</>
                  }
                  <PQCBadge score={scanResult.quantum_score} />
                  {scanResult.invariants_result?.hasCircuitBreaker && (
                    <div className="flex items-center gap-1 px-2 py-1 border border-emerald-500/50 bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold uppercase">
                      <ShieldCheck className="w-3 h-3" />Active Defense
                    </div>
                  )}
                </div>
                <button onClick={copyPermalink} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors" data-testid="button-copy-permalink">
                  <Link className="w-3.5 h-3.5" />Copy permalink
                </button>
              </div>

              {/* Top grid: Metadata | Risk Summary | Quantum Gauge */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card className="col-span-1 border-border bg-card rounded-none">
                  <CardContent className="p-6">
                    <h3 className="text-sm text-muted-foreground uppercase tracking-widest mb-4 border-b border-border pb-2">Target Metadata</h3>
                    <div className="space-y-3 text-sm">
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground">Network:</span>
                        <span className="text-foreground uppercase text-xs">{NETWORKS.find(n => n.value === scanResult.network)?.label ?? scanResult.network}</span>
                      </div>
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-muted-foreground shrink-0">Address:</span>
                        <span className="text-foreground break-all font-mono text-xs">{scanResult.address}</span>
                      </div>
                      {scanResult.implementation && scanResult.implementation !== scanResult.address && (
                        <div className="flex justify-between items-start gap-2">
                          <span className="text-muted-foreground shrink-0">Impl:</span>
                          <span className="text-foreground break-all font-mono text-xs">{scanResult.implementation}</span>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                <Card className="col-span-1 border-border bg-card rounded-none">
                  <CardContent className="p-6">
                    <h3 className="text-sm text-muted-foreground uppercase tracking-widest mb-4 border-b border-border pb-2">Risk Summary</h3>
                    <div className="space-y-2">
                      {(["High", "Medium", "Low", "Informational"] as const).map((impact) => {
                        const count = scanResult.slither_raw?.results?.detectors?.filter(d => d.impact === impact).length ?? 0;
                        if (count === 0 && impact !== "High" && impact !== "Medium") return null;
                        const colorClass = impact === "High" && count > 0 ? "text-destructive" : impact === "Medium" && count > 0 ? "text-amber-500" : impact === "Low" && count > 0 ? "text-yellow-500" : "text-muted-foreground";
                        return (
                          <div key={impact} className="flex justify-between items-center text-sm">
                            <span className="text-muted-foreground">{impact}</span>
                            <span className={`font-bold ${colorClass}`}>{count}</span>
                          </div>
                        );
                      })}
                      {scanResult.exploit_poc && (
                        <div className="pt-2 border-t border-border">
                          <div className="flex items-center gap-1.5 text-[10px] text-destructive font-mono font-bold uppercase">
                            <FileCode2 className="w-3 h-3" />Foundry PoC Available
                          </div>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {scanResult.quantum_score != null ? (
                  <QuantumGauge score={scanResult.quantum_score} />
                ) : (
                  <Card className="col-span-1 border-border bg-card rounded-none">
                    <CardContent className="p-6 flex items-center justify-center">
                      <span className="text-xs text-muted-foreground">Quantum score unavailable</span>
                    </CardContent>
                  </Card>
                )}
              </div>

              {/* Tabbed analysis panels */}
              <Tabs defaultValue="findings" className="w-full">
                <TabsList className="w-full justify-start rounded-none bg-card border border-border h-auto p-0 gap-0">
                  {[
                    { value: "findings", label: "Findings & Snippets", icon: AlertTriangle },
                    { value: "active-defense", label: "Active Defense", icon: ShieldCheck },
                    { value: "exploit-poc", label: "Exploit PoC", icon: FileCode2 },
                    { value: "audit-report", label: "AI Audit Report", icon: Atom },
                  ].map(({ value, label, icon: Icon }) => (
                    <TabsTrigger key={value} value={value}
                      className="rounded-none border-r border-border px-4 py-3 text-xs uppercase tracking-wider font-mono data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=inactive]:text-muted-foreground h-auto">
                      <Icon className="w-3.5 h-3.5 mr-1.5" />{label}
                    </TabsTrigger>
                  ))}
                </TabsList>

                {/* ── Findings & Snippets ── */}
                <TabsContent value="findings" className="mt-0 border border-t-0 border-border p-6 space-y-6">
                  {/* Slither Findings */}
                  {scanResult.slither_raw?.results?.detectors && scanResult.slither_raw.results.detectors.length > 0 ? (
                    <div>
                      <div className="flex items-center gap-2 mb-4 text-xs text-muted-foreground uppercase tracking-widest">
                        <AlertTriangle className="w-3.5 h-3.5 text-primary" />
                        Slither Analysis — {scanResult.slither_raw.results.detectors.length} findings
                      </div>
                      <Accordion type="multiple" className="w-full">
                        {scanResult.slither_raw.results.detectors.map((detector, i) => {
                          const badgeColor = detector.impact === "High" ? "bg-destructive/20 text-destructive border-destructive" : detector.impact === "Medium" ? "bg-amber-500/20 text-amber-500 border-amber-500" : detector.impact === "Low" ? "bg-yellow-500/20 text-yellow-500 border-yellow-500" : "bg-muted text-muted-foreground border-border";
                          return (
                            <AccordionItem value={`item-${i}`} key={i} className="border-border">
                              <AccordionTrigger className="hover:no-underline hover:bg-muted/50 px-2 py-3">
                                <div className="flex items-center gap-4 text-left">
                                  <Badge variant="outline" className={`rounded-none font-mono text-xs uppercase ${badgeColor}`}>{detector.impact}</Badge>
                                  <span className="font-bold text-sm text-foreground">{detector.check}</span>
                                </div>
                              </AccordionTrigger>
                              <AccordionContent className="px-2 pt-2 pb-4 text-sm text-muted-foreground">
                                <p className="mb-4 text-foreground/80 leading-relaxed">{detector.description}</p>
                                {detector.elements && detector.elements.length > 0 && (
                                  <div className="space-y-2 bg-background p-4 border border-border">
                                    <span className="text-xs uppercase text-primary">Affected Elements</span>
                                    {detector.elements.map((el, j) => (
                                      <div key={j} className="text-xs font-mono break-all">
                                        <span className="text-foreground">- {el.name}</span>
                                        {el.source_mapping?.filename_short && (
                                          <span className="text-muted-foreground ml-2">({el.source_mapping.filename_short}:{(el.source_mapping.lines as number[] | undefined)?.join(",")})</span>
                                        )}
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
                  ) : (
                    <p className="text-sm text-muted-foreground py-4">No High/Medium findings from Slither.</p>
                  )}

                  {/* High Risk Snippets with PoC Download */}
                  {scanResult.high_risk_snippets && scanResult.high_risk_snippets.length > 0 && (
                    <div className="border border-destructive/50 relative overflow-hidden">
                      <div className="absolute top-0 left-0 w-1 h-full bg-destructive" />
                      <div className="p-6">
                        <h3 className="text-sm text-destructive uppercase tracking-widest mb-6 border-b border-border pb-2">High Risk Code Snippets</h3>
                        <div className="space-y-6">
                          {scanResult.high_risk_snippets.map((snippet, i) => (
                            <div key={i} className="border border-border">
                              <div className="bg-background px-4 py-2 border-b border-border flex justify-between items-center text-xs flex-wrap gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-primary font-bold">{snippet.type} / {snippet.function}</span>
                                  <span className="text-muted-foreground">{snippet.file}:{snippet.line_start}-{snippet.line_end}</span>
                                </div>
                                {scanResult.exploit_poc && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => downloadSol(scanResult.exploit_poc!, `exploit_${scanResult.address.slice(0, 8)}.t.sol`)}
                                    className="rounded-none font-mono text-[10px] border-destructive/50 text-destructive hover:bg-destructive/10 gap-1 h-7 px-2"
                                    data-testid={`button-download-poc-${i}`}
                                  >
                                    <Download className="w-3 h-3" />Download PoC (.sol)
                                  </Button>
                                )}
                              </div>
                              <div className="bg-background/50 p-4 overflow-x-auto">
                                <pre className="text-xs font-mono text-foreground/90 whitespace-pre">{snippet.code}</pre>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </TabsContent>

                {/* ── Active Defense ── */}
                <TabsContent value="active-defense" className="mt-0 border border-t-0 border-border p-6">
                  <ActiveDefenseTab result={scanResult} />
                </TabsContent>

                {/* ── Exploit PoC ── */}
                <TabsContent value="exploit-poc" className="mt-0 border border-t-0 border-border p-6">
                  <ExploitPoCTab poc={scanResult.exploit_poc} address={scanResult.address} />
                </TabsContent>

                {/* ── AI Audit Report ── */}
                <TabsContent value="audit-report" className="mt-0 border border-t-0 border-border p-6">
                  {scanResult.security_report ? (
                    <div className="prose prose-invert prose-emerald max-w-none font-sans" data-testid="security-report">
                      <ReactMarkdown>{scanResult.security_report}</ReactMarkdown>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No report available.</p>
                  )}
                </TabsContent>
              </Tabs>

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
