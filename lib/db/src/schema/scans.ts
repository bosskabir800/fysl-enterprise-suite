import { pgTable, serial, text, jsonb, timestamp, integer, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const scansTable = pgTable("scans", {
  id: serial("id").primaryKey(),
  address: text("address").notNull(),
  network: text("network").notNull(),
  implementation: text("implementation").notNull(),
  slither_results: jsonb("slither_results").notNull(),
  high_risk_snippets: jsonb("high_risk_snippets").notNull(),
  security_report: text("security_report").notNull(),
  quantum_score: integer("quantum_score"),
  exploit_poc: text("exploit_poc"),
  poc_verified: boolean("poc_verified"),
  invariants: text("invariants"),
  mica_report: text("mica_report"),
  formal_specs: text("formal_specs"),
  monitoring_bot_code: text("monitoring_bot_code"),
  oracle_analysis: text("oracle_analysis"),
  trust_score: integer("trust_score"),
  code_hash: text("code_hash"),
  // Cluster 1 Final Polish
  storage_layout: text("storage_layout"),
  storage_collision_report: text("storage_collision_report"),
  zk_assessment: text("zk_assessment"),
  zk_keywords: text("zk_keywords"),
  certificate_metadata: text("certificate_metadata"),
  // Chain-Agnostic Fuzzer
  fuzzing_result: text("fuzzing_result"),
  created_at: timestamp("created_at").defaultNow().notNull(),
});

export const insertScanSchema = createInsertSchema(scansTable).omit({ id: true, created_at: true });
export type InsertScan = z.infer<typeof insertScanSchema>;
export type Scan = typeof scansTable.$inferSelect;
