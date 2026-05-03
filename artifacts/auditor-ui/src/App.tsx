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

function getPermalinkUrl(address: string, network: string) {
  const base = window.location.origin + window.location.pathname;
  return `${base}?addr=${address}&network=${network}`;
}

// ─── Quantum Score Gauge ──────────────────────────────────────────────────────

function QuantumGauge({ score }: { score: number }) {
  const clampedScore = Math.max(0, Math.min(100, score));
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clampedScore / 100) * circumference;

  let scoreColor = "#ef4444"; // red — 0-25
  let scoreLabel = "CRITICAL";
  let badgeClass = "bg-destructive/20 text-destructive border-destructive";
  if (clampedScore >= 90) { scoreColor = "#22c55e"; scoreLabel = "EXCELLENT"; badgeClass = "bg-emerald-500/20 text-emerald-400 border-emerald-500"; }
  else if (clampedScore >= 75) { scoreColor = "#3b82f6"; scoreLabel = "GOOD"; badgeClass = "bg-blue-500/20 text-blue-400 border-blue-500"; }
  else if (clampedScore >= 51) { scoreColor = "#a855f7"; scoreLabel = "MODERATE"; badgeClass = "bg-purple-500/20 text-purple-400 border-purple-500"; }
  else if (clampedScore >= 26) { scoreColor = "#f97316"; scoreLabel = "POOR"; badgeClass = "bg-orange-500/20 text-orange-400 border-orange-500"; }

  return (
    <Card className="border-border bg-card rounded-none" data-testid="quantum-gauge">
      <CardContent className="p-6">
        <div className="flex items-center gap-2 mb-5 border-b border-border pb-2">
          <Atom className="w-4 h-4 text-blue-400" />
          <h3 className="text-sm text-muted-foreground uppercase tracking-widest">Quantum Resistance</h3>
        </div>

        <div className="flex flex-col items-center gap-4">
          {/* SVG Ring Gauge */}
          <div className="relative w-36 h-36">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
              {/* Track */}
              <circle
                cx="60" cy="60" r={radius}
                fill="none"
                stroke="hsl(var(--border))"
                strokeWidth="10"
              />
              {/* Progress */}
              <motion.circle
                cx="60" cy="60" r={radius}
                fill="none"
                stroke={scoreColor}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset }}
                transition={{ duration: 1.2, ease: "easeOut" }}
                style={{ filter: `drop-shadow(0 0 6px ${scoreColor})` }}
              />
            </svg>
            {/* Center text */}
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <motion.span
                className="text-3xl font-bold font-mono"
                style={{ color: scoreColor }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.4 }}
              >
                {clampedScore}
              </motion.span>
              <span className="text-[10px] text-muted-foreground uppercase tracking-widest">/ 100</span>
            </div>
          </div>

          {/* Badge */}
          <Badge variant="outline" className={`rounded-none font-mono text-xs uppercase px-3 py-1 ${badgeClass}`}>
            PQC {scoreLabel}
          </Badge>

          {/* Scale legend */}
          <div className="w-full space-y-1 text-[10px] text-muted-foreground font-mono">
            {[
              { range: "90-100", label: "EXCELLENT", color: "text-emerald-400" },
              { range: "75-89", label: "GOOD", color: "text-blue-400" },
              { range: "51-74", label: "MODERATE", color: "text-purple-400" },
              { range: "26-50", label: "POOR", color: "text-orange-400" },
              { range: "0-25", label: "CRITICAL", color: "text-destructive" },
            ].map(({ range, label, color }) => (
              <div key={range} className="flex justify-between">
                <span className={color}>{range}</span>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* PQC Compliance Info */}
        <div className="mt-4 pt-4 border-t border-border text-[10px] text-muted-foreground space-y-1">
          <p className="font-bold text-blue-400 uppercase tracking-widest">NIST PQC Standards</p>
          <p>CRYSTALS-Dilithium — Signatures</p>
          <p>CRYSTALS-Kyber — Key Encapsulation</p>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── PQC Compliance Badge (sidebar / summary) ─────────────────────────────────

function PQCBadge({ score }: { score: number | null | undefined }) {
  if (score == null) return null;
  const compliant = score >= 75;
  return (
    <div
      className={`flex items-center gap-1.5 px-2 py-1 border text-[10px] font-mono font-bold uppercase tracking-widest ${
        compliant
          ? "border-blue-500/50 bg-blue-500/10 text-blue-400"
          : "border-orange-500/50 bg-orange-500/10 text-orange-400"
      }`}
      data-testid="pqc-badge"
    >
      <Atom className="w-3 h-3" />
      {compliant ? "PQC Compliant" : "PQC Non-Compliant"}
    </div>
  );
}

// ─── Recent Audits Gallery ────────────────────────────────────────────────────

function RecentAuditsGallery({
  onSelect,
}: {
  onSelect: (addr: string, network: SupportedNetwork) => void;
}) {
  const { data: recent, isLoading } = useGetRecentScans(
    { limit: 5 },
    { query: { queryKey: getGetRecentScansQueryKey({ limit: 5 }), refetchOnWindowFocus: false } }
  );

  if (isLoading) {
    return (
      <div className="w-full max-w-5xl mt-2">
        <div className="flex items-center gap-2 mb-3">
          <Clock className="w-4 h-4 text-muted-foreground" />
          <span className="text-xs text-muted-foreground uppercase tracking-widest">Recent Audits</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-24 bg-card border border-border animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!recent || recent.length === 0) return null;

  return (
    <motion.div
      className="w-full max-w-5xl mt-2"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.2 }}
    >
      <div className="flex items-center gap-2 mb-3">
        <Clock className="w-4 h-4 text-muted-foreground" />
        <span className="text-xs text-muted-foreground uppercase tracking-widest">Recent Audits</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {(recent as RecentScan[]).map((scan) => {
          const hasHigh = scan.high_finding_count > 0;
          const hasMed = scan.medium_finding_count > 0;
          const riskColor = hasHigh
            ? "border-destructive/50 hover:border-destructive"
            : hasMed
            ? "border-amber-500/40 hover:border-amber-500"
            : "border-border hover:border-primary";
          const net = (scan.network ?? "ethereum-mainnet") as SupportedNetwork;
          const netShort = NETWORKS.find((n) => n.value === net)?.short ?? "ETH";

          return (
            <button
              key={scan.id}
              onClick={() => onSelect(scan.address, net)}
              className={`group text-left p-3 bg-card border ${riskColor} transition-all duration-150 focus:outline-none focus:ring-1 focus:ring-primary`}
              data-testid={`recent-scan-${scan.id}`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-mono text-xs text-primary font-bold group-hover:underline">
                  {shortAddr(scan.address)}
                </span>
                <span className="text-[9px] text-muted-foreground border border-border px-1">{netShort}</span>
              </div>
              <div className="flex gap-1 flex-wrap mb-1">
                {scan.high_finding_count > 0 && (
                  <span className="text-[10px] text-destructive font-bold">{scan.high_finding_count}H</span>
                )}
                {scan.medium_finding_count > 0 && (
                  <span className="text-[10px] text-amber-500 font-bold">{scan.medium_finding_count}M</span>
                )}
                {scan.snippet_count > 0 && (
                  <span className="text-[10px] text-muted-foreground">{scan.snippet_count} snips</span>
                )}
              </div>
              {scan.quantum_score != null && (
                <div className="text-[10px] text-blue-400 font-mono">QS: {scan.quantum_score}</div>
              )}
              <div className="text-[10px] text-muted-foreground">{timeAgo(scan.created_at)}</div>
            </button>
          );
        })}
      </div>
    </motion.div>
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

  // Permalink: auto-trigger on ?addr= mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const addr = params.get("addr");
    const net = params.get("network") as SupportedNetwork | null;
    if (addr && /^0x[a-fA-F0-9]{40}$/i.test(addr)) {
      const network = net && ["ethereum-mainnet", "base-mainnet", "polygon-mainnet"].includes(net)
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
    if (addr) navigator.clipboard.writeText(getPermalinkUrl(addr, net));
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
          Multi-chain smart contract vulnerability scanner with Slither analysis, AI threat modeling, and post-quantum cryptography assessment.
        </p>
      </header>

      <main className="w-full max-w-5xl flex flex-col gap-6">

        {/* Scan Form */}
        <Card className="border-border bg-card shadow-lg">
          <CardContent className="p-6">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col sm:flex-row gap-3 items-start">
                {/* Network selector */}
                <FormField
                  control={form.control}
                  name="network"
                  render={({ field }) => (
                    <FormItem className="w-full sm:w-48 shrink-0">
                      <Select
                        value={field.value}
                        onValueChange={(val) => {
                          field.onChange(val);
                          setSelectedNetwork(val as SupportedNetwork);
                        }}
                        disabled={isScanning}
                      >
                        <SelectTrigger
                          className="h-12 font-mono bg-background border-border text-foreground focus:ring-primary rounded-none"
                          data-testid="select-network"
                        >
                          <SelectValue />
                          <ChevronDown className="w-4 h-4 opacity-50" />
                        </SelectTrigger>
                        <SelectContent className="font-mono rounded-none">
                          {NETWORKS.map((n) => (
                            <SelectItem key={n.value} value={n.value} className="rounded-none">
                              {n.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />

                {/* Address input */}
                <FormField
                  control={form.control}
                  name="address"
                  render={({ field }) => (
                    <FormItem className="flex-1 w-full">
                      <FormControl>
                        <div className="relative">
                          <Shield className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                          <Input
                            placeholder="0x..."
                            className="pl-10 font-mono bg-background border-border text-foreground focus-visible:ring-primary h-12 rounded-none"
                            {...field}
                            disabled={isScanning}
                            data-testid="input-address"
                          />
                        </div>
                      </FormControl>
                      <FormMessage data-testid="error-address" className="text-destructive font-mono text-xs mt-2" />
                    </FormItem>
                  )}
                />

                <Button
                  type="submit"
                  disabled={isScanning}
                  className="h-12 px-8 font-bold uppercase tracking-wider bg-primary text-primary-foreground hover:bg-primary/80 w-full sm:w-auto rounded-none"
                  data-testid="button-scan"
                >
                  {isScanning ? "Scanning..." : "Initialize Scan"}
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>

        {/* Recent Audits Gallery */}
        {!isScanning && !scanResult && (
          <RecentAuditsGallery onSelect={(addr, net) => runScan(addr, net)} />
        )}

        {/* Loading / Error / Results */}
        <AnimatePresence mode="wait">
          {isScanning && (
            <motion.div
              key="loading"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="flex flex-col items-center justify-center p-12 border border-border bg-card/50"
            >
              <div className="w-full max-w-md space-y-6">
                <div className="flex justify-between text-xs text-primary uppercase">
                  <span>System Status</span>
                  <span className="animate-pulse">Processing</span>
                </div>
                <div className="h-2 w-full bg-background border border-border overflow-hidden">
                  <motion.div
                    className="h-full bg-primary"
                    initial={{ width: "0%" }}
                    animate={{ width: "100%" }}
                    transition={{ duration: 45, ease: "linear" }}
                  />
                </div>
                <div className="space-y-2 text-xs text-muted-foreground font-mono">
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>&gt; Resolving contract proxy on {NETWORKS.find(n => n.value === selectedNetwork)?.label}...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2.5 }}>&gt; Fetching verified source code via Etherscan V2...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 5.0 }}>&gt; Initializing Slither static analysis...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 10.0 }}>&gt; Identifying high-risk snippets...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 15.0 }}>&gt; Generating AI threat model + PQC assessment...</motion.p>
                </div>
              </div>
            </motion.div>
          )}

          {!isScanning && scanMutation.isError && (
            <motion.div
              key="error"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="p-6 border border-destructive bg-destructive/10 text-destructive text-sm"
            >
              <div className="flex items-center gap-2 font-bold mb-2">
                <ShieldAlert className="w-5 h-5" />
                SCAN FAILED
              </div>
              <p>{(scanMutation.error as { error?: string })?.error ?? "An unknown error occurred during scanning."}</p>
            </motion.div>
          )}

          {!isScanning && scanResult && (
            <motion.div
              key="results"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col gap-6"
              data-testid="results-dashboard"
            >
              {/* Result header bar */}
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-3 flex-wrap">
                  {scanResult.cached ? (
                    <>
                      <Database className="w-3.5 h-3.5 text-primary" />
                      <span className="text-xs text-primary">Served from cache</span>
                      {scanResult.created_at && (
                        <span className="text-xs text-muted-foreground">· scanned {timeAgo(scanResult.created_at)}</span>
                      )}
                    </>
                  ) : (
                    <>
                      <Zap className="w-3.5 h-3.5 text-primary" />
                      <span className="text-xs text-primary">Live scan complete</span>
                      {scanResult.created_at && (
                        <span className="text-xs text-muted-foreground">· {new Date(scanResult.created_at).toLocaleTimeString()}</span>
                      )}
                    </>
                  )}
                  <PQCBadge score={scanResult.quantum_score} />
                </div>
                <button
                  onClick={copyPermalink}
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
                  data-testid="button-copy-permalink"
                >
                  <Link className="w-3.5 h-3.5" />
                  Copy permalink
                </button>
              </div>

              {/* Top grid: Metadata | Risk Summary | Quantum Gauge */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Metadata */}
                <Card className="col-span-1 border-border bg-card rounded-none">
                  <CardContent className="p-6">
                    <h3 className="text-sm text-muted-foreground uppercase tracking-widest mb-4 border-b border-border pb-2">Target Metadata</h3>
                    <div className="space-y-3 text-sm">
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground">Network:</span>
                        <span className="text-foreground uppercase text-xs">
                          {NETWORKS.find(n => n.value === scanResult.network)?.label ?? scanResult.network}
                        </span>
                      </div>
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-muted-foreground shrink-0">Address:</span>
                        <span className="text-foreground break-all font-mono text-xs" data-testid="text-address">{scanResult.address}</span>
                      </div>
                      {scanResult.implementation && scanResult.implementation !== scanResult.address && (
                        <div className="flex justify-between items-start gap-2">
                          <span className="text-muted-foreground shrink-0">Impl:</span>
                          <span className="text-foreground break-all font-mono text-xs" data-testid="text-implementation">{scanResult.implementation}</span>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Risk Summary */}
                <Card className="col-span-1 border-border bg-card rounded-none">
                  <CardContent className="p-6">
                    <h3 className="text-sm text-muted-foreground uppercase tracking-widest mb-4 border-b border-border pb-2">Risk Summary</h3>
                    <div className="space-y-2">
                      {(["High", "Medium", "Low", "Informational", "Optimization"] as const).map((impact) => {
                        const count = scanResult.slither_raw?.results?.detectors?.filter(d => d.impact === impact).length ?? 0;
                        if (count === 0 && impact !== "High" && impact !== "Medium") return null;
                        let colorClass = "text-muted-foreground";
                        if (impact === "High" && count > 0) colorClass = "text-destructive";
                        else if (impact === "Medium" && count > 0) colorClass = "text-amber-500";
                        else if (impact === "Low" && count > 0) colorClass = "text-yellow-500";
                        else if (impact === "Informational" && count > 0) colorClass = "text-blue-400";
                        return (
                          <div key={impact} className="flex justify-between items-center text-sm" data-testid={`risk-${impact.toLowerCase()}`}>
                            <span className="text-muted-foreground">{impact}</span>
                            <span className={`font-bold ${colorClass}`}>{count}</span>
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>

                {/* Quantum Score Gauge */}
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

              {/* Slither Findings */}
              {scanResult.slither_raw?.results?.detectors && scanResult.slither_raw.results.detectors.length > 0 && (
                <Card className="border-border bg-card rounded-none">
                  <CardContent className="p-6">
                    <div className="flex items-center gap-2 mb-6 border-b border-border pb-2">
                      <AlertTriangle className="w-4 h-4 text-primary" />
                      <h3 className="text-sm text-muted-foreground uppercase tracking-widest">Slither Analysis</h3>
                      <span className="ml-auto text-xs text-muted-foreground">{scanResult.slither_raw.results.detectors.length} findings</span>
                    </div>
                    <Accordion type="multiple" className="w-full">
                      {scanResult.slither_raw.results.detectors.map((detector, i) => {
                        let badgeColor = "bg-muted text-muted-foreground border-border";
                        if (detector.impact === "High") badgeColor = "bg-destructive/20 text-destructive border-destructive";
                        else if (detector.impact === "Medium") badgeColor = "bg-amber-500/20 text-amber-500 border-amber-500";
                        else if (detector.impact === "Low") badgeColor = "bg-yellow-500/20 text-yellow-500 border-yellow-500";
                        return (
                          <AccordionItem value={`item-${i}`} key={i} className="border-border" data-testid={`finding-${i}`}>
                            <AccordionTrigger className="hover:no-underline hover:bg-muted/50 px-2 py-3">
                              <div className="flex items-center gap-4 text-left">
                                <Badge variant="outline" className={`rounded-none font-mono text-xs uppercase ${badgeColor}`}>
                                  {detector.impact}
                                </Badge>
                                <span className="font-bold text-sm text-foreground">{detector.check}</span>
                              </div>
                            </AccordionTrigger>
                            <AccordionContent className="px-2 pt-2 pb-4 text-sm text-muted-foreground">
                              <p className="mb-4 text-foreground/80 leading-relaxed">{detector.description}</p>
                              {detector.elements && detector.elements.length > 0 && (
                                <div className="space-y-2 mt-4 bg-background p-4 border border-border">
                                  <span className="text-xs uppercase text-primary">Affected Elements</span>
                                  {detector.elements.map((el, j) => (
                                    <div key={j} className="text-xs font-mono break-all">
                                      <span className="text-foreground">- {el.name}</span>
                                      {el.source_mapping?.filename_short && (
                                        <span className="text-muted-foreground ml-2">
                                          ({el.source_mapping.filename_short}:{(el.source_mapping.lines as number[] | undefined)?.join(",")})
                                        </span>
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
                  </CardContent>
                </Card>
              )}

              {/* High Risk Snippets */}
              {scanResult.high_risk_snippets && scanResult.high_risk_snippets.length > 0 && (
                <Card className="border-destructive/50 bg-card rounded-none relative overflow-hidden">
                  <div className="absolute top-0 left-0 w-1 h-full bg-destructive" />
                  <CardContent className="p-6">
                    <h3 className="text-sm text-destructive uppercase tracking-widest mb-6 border-b border-border pb-2">High Risk Code Snippets</h3>
                    <div className="space-y-6">
                      {scanResult.high_risk_snippets.map((snippet, i) => (
                        <div key={i} className="border border-border" data-testid={`snippet-${i}`}>
                          <div className="bg-background px-4 py-2 border-b border-border flex justify-between items-center text-xs">
                            <span className="text-primary font-bold">{snippet.type} / {snippet.function}</span>
                            <span className="text-muted-foreground">{snippet.file}:{snippet.line_start}-{snippet.line_end}</span>
                          </div>
                          <div className="bg-background/50 p-4 overflow-x-auto">
                            <pre className="text-xs font-mono text-foreground/90 whitespace-pre">{snippet.code}</pre>
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Security Report (AI + PQC) */}
              {scanResult.security_report && (
                <Card className="border-primary/30 bg-card rounded-none">
                  <CardContent className="p-6 lg:p-10">
                    <h3 className="text-sm text-primary uppercase tracking-widest mb-8 border-b border-border pb-2">AI Threat Model + PQC Assessment</h3>
                    <div className="prose prose-invert prose-emerald max-w-none font-sans" data-testid="security-report">
                      <ReactMarkdown>{scanResult.security_report}</ReactMarkdown>
                    </div>
                  </CardContent>
                </Card>
              )}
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
