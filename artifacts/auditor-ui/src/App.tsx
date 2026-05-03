import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useScanContract } from "@workspace/api-client-react";
import { ScanResult } from "@workspace/api-client-react/src/generated/api.schemas";
import { Shield, ShieldAlert, TerminalSquare, AlertTriangle } from "lucide-react";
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
import { Toaster } from "@/components/ui/toaster";
import ReactMarkdown from "react-markdown";

const queryClient = new QueryClient();

const scanSchema = z.object({
  address: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Invalid Ethereum contract address"),
});

function AppContent() {
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);

  const scanMutation = useScanContract();

  const form = useForm<z.infer<typeof scanSchema>>({
    resolver: zodResolver(scanSchema),
    defaultValues: { address: "" },
  });

  const onSubmit = (values: z.infer<typeof scanSchema>) => {
    setScanResult(null);
    scanMutation.mutate(
      { data: { address: values.address } },
      {
        onSuccess: (data) => {
          setScanResult(data);
        },
      }
    );
  };

  const isScanning = scanMutation.isPending;

  return (
    <div className="min-h-screen w-full bg-background text-foreground font-mono flex flex-col items-center p-4 sm:p-8">
      {/* Header */}
      <header className="w-full max-w-5xl mb-12 mt-8 flex flex-col items-center justify-center text-center">
        <div className="flex items-center gap-3 mb-4">
          <TerminalSquare className="w-8 h-8 text-primary" />
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-primary uppercase">SECURITY_AUDITOR_TERMINAL</h1>
        </div>
        <p className="text-muted-foreground text-sm max-w-xl">
          Advanced smart contract vulnerability scanning. Automated Slither analysis, proxy resolution, and AI threat modeling.
        </p>
      </header>

      {/* Main Container */}
      <main className="w-full max-w-5xl flex flex-col gap-8">

        {/* Scan Form */}
        <Card className="border-border bg-card shadow-lg">
          <CardContent className="p-6">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col sm:flex-row gap-4 items-start">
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
                            className="pl-10 font-mono bg-background border-border text-foreground focus-visible:ring-primary h-12"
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
                  className="h-12 px-8 font-bold uppercase tracking-wider bg-primary text-primary-foreground hover:bg-primary/80 w-full sm:w-auto"
                  data-testid="button-scan"
                >
                  {isScanning ? "Scanning..." : "Initialize Scan"}
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>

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
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>&gt; Resolving contract proxy...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2.5 }}>&gt; Fetching verified source code...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 5.0 }}>&gt; Initializing Slither static analysis...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 10.0 }}>&gt; Identifying high-risk snippets...</motion.p>
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 15.0 }}>&gt; Generating AI threat model report...</motion.p>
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
              {/* Metadata & Summary Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card className="col-span-1 md:col-span-2 border-border bg-card rounded-none">
                  <CardContent className="p-6">
                    <h3 className="text-sm text-muted-foreground uppercase tracking-widest mb-4 border-b border-border pb-2">Target Metadata</h3>
                    <div className="space-y-3 text-sm">
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground">Network:</span>
                        <span className="text-foreground uppercase">{scanResult.network}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground">Address:</span>
                        <span className="text-foreground break-all ml-4" data-testid="text-address">{scanResult.address}</span>
                      </div>
                      {scanResult.implementation && scanResult.implementation !== scanResult.address && (
                        <div className="flex justify-between items-center">
                          <span className="text-muted-foreground">Implementation:</span>
                          <span className="text-foreground break-all ml-4" data-testid="text-implementation">{scanResult.implementation}</span>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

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
              </div>

              {/* Slither Findings */}
              {scanResult.slither_raw?.results?.detectors && scanResult.slither_raw.results.detectors.length > 0 && (
                <Card className="border-border bg-card rounded-none">
                  <CardContent className="p-6">
                    <div className="flex items-center gap-2 mb-6 border-b border-border pb-2">
                      <AlertTriangle className="w-4 h-4 text-primary" />
                      <h3 className="text-sm text-muted-foreground uppercase tracking-widest">Slither Analysis</h3>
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
                            <pre className="text-xs font-mono text-foreground/90 whitespace-pre">
                              {snippet.code}
                            </pre>
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Security Report (AI) */}
              {scanResult.security_report && (
                <Card className="border-primary/30 bg-card rounded-none">
                  <CardContent className="p-6 lg:p-10">
                    <h3 className="text-sm text-primary uppercase tracking-widest mb-8 border-b border-border pb-2">AI Threat Model Report</h3>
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
