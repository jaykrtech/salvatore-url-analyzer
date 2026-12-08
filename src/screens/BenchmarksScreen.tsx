import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import metricsJson from '../data/benchmarks/metrics.json';
import robustnessJson from '../data/benchmarks/robustness_metrics.json';

interface EngineMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  fpr: number;
  roc_auc: number;
  median_latency_ms: number;
  confusion_matrix: { tn: number; fp: number; fn: number; tp: number };
}

interface RobustnessFamily {
  family: string;
  v1_original_detection_rate: number;
  rf_original_detection_rate: number;
  v1_mutated_rate: number;
  v1_degradation_pp: number;
  rf_mutated_rate: number;
  rf_degradation_pp: number;
}

const metrics = metricsJson as unknown as {
  dataset_summary: { total: number; test: number };
  v1_primary: EngineMetrics;
  v1_sensitive: EngineMetrics;
  rf_baseline: EngineMetrics;
  ablation: Record<'lexical_10' | 'derived_10' | 'combined_20', EngineMetrics>;
  hybrid_validation: { val_f1_v1: number; val_f1_hybrid: number; enable_arbitration: boolean };
  feature_importances: { name: string; importance: number }[];
};
const families = (robustnessJson as unknown as { families: RobustnessFamily[] }).families;

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const fmt3 = (v: number) => v.toFixed(3);
const fmtInt = (v: number) => v.toLocaleString('en-US');

type ColumnDef = { label: string; get: (m: EngineMetrics) => string };
const COLUMNS: ColumnDef[] = [
  { label: 'Acc', get: (m) => pct(m.accuracy) },
  { label: 'Prec', get: (m) => pct(m.precision) },
  { label: 'Rec', get: (m) => pct(m.recall) },
  { label: 'F1', get: (m) => fmt3(m.f1) },
  { label: 'FPR', get: (m) => pct(m.fpr) },
  { label: 'AUC', get: (m) => fmt3(m.roc_auc) },
  { label: 'ms', get: (m) => m.median_latency_ms.toFixed(2) },
];

const ENGINES: { key: string; label: string; sub: string; data: EngineMetrics }[] = [
  { key: 'p', label: 'V1 Primary', sub: 'score ≥ 51', data: metrics.v1_primary },
  { key: 's', label: 'V1 Sensitive', sub: 'score ≥ 26', data: metrics.v1_sensitive },
  { key: 'rf', label: 'RF Baseline', sub: 'p ≥ 0.50', data: metrics.rf_baseline },
];

const ABLATIONS: { key: string; label: string; data: EngineMetrics }[] = [
  { key: 'l', label: 'Lexical 10', data: metrics.ablation.lexical_10 },
  { key: 'd', label: 'Derived 10', data: metrics.ablation.derived_10 },
  { key: 'c', label: 'Combined 20', data: metrics.ablation.combined_20 },
];

// ── Sub-components ────────────────────────────────────────────────────────
const MetricRow = ({ label, sub, data, indent }: { label: string; sub?: string; data: EngineMetrics; indent?: boolean }) => (
  <View style={[styles.tableRow, indent && styles.ablationRow]}>
    <View style={styles.nameCol}>
      <Text style={[styles.cellName, indent && styles.cellNameSmall]} numberOfLines={1}>{label}</Text>
      {sub ? <Text style={styles.cellSub}>{sub}</Text> : null}
    </View>
    {COLUMNS.map((c) => (
      <Text key={c.label} style={styles.cell}>{c.get(data)}</Text>
    ))}
  </View>
);

const HeaderRow = () => (
  <View style={[styles.tableRow, styles.tableHead]}>
    <View style={styles.nameCol} />
    {COLUMNS.map((c) => (
      <Text key={c.label} style={[styles.cell, styles.cellHead]}>{c.label}</Text>
    ))}
  </View>
);

const ConfusionGrid = ({ title, cm }: { title: string; cm: EngineMetrics['confusion_matrix'] }) => {
  const cells: { label: string; value: number; good: boolean }[] = [
    { label: 'TN', value: cm.tn, good: true },
    { label: 'FP', value: cm.fp, good: false },
    { label: 'FN', value: cm.fn, good: false },
    { label: 'TP', value: cm.tp, good: true },
  ];
  return (
    <View style={styles.cmBlock}>
      <Text style={styles.cmTitle}>{title}</Text>
      <View style={styles.cmGrid}>
        {cells.map((c) => {
          const color = c.good ? '#22c55e' : '#ef4444';
          return (
            <View key={c.label} style={[styles.cmCell, { backgroundColor: `${color}14`, borderColor: `${color}44` }]}>
              <Text style={[styles.cmValue, { color }]}>{fmtInt(c.value)}</Text>
              <Text style={styles.cmLabel}>{c.label}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
};

// `pp` is the drop from the original rate, so a negative value is a gain.
const Delta = ({ pp }: { pp: number }) => {
  const rounded = Math.round(pp * 10) / 10;
  const sign = rounded > 0 ? '−' : rounded < 0 ? '+' : '';
  return (
    <Text style={[styles.delta, { color: pp >= 8 ? '#ef4444' : pp >= 5 ? '#f97316' : '#eab308' }]}>
      {sign}{Math.abs(rounded).toFixed(1)} pp
    </Text>
  );
};

// ── Screen ─────────────────────────────────────────────────────────────────
export default function BenchmarksScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [showAblation, setShowAblation] = useState(false);

  const { dataset_summary: ds, hybrid_validation: hv } = metrics;
  const top10 = metrics.feature_importances.slice(0, 10);
  const maxImp = Math.max(...top10.map((f) => f.importance), 0.0001);

  return (
    <LinearGradient colors={['#0f172a', '#064e3b']} style={styles.container}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 40 },
        ]}
      >
        <TouchableOpacity style={styles.back} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color="#94a3b8" />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>

        <Text style={styles.pageTitle}>Model Benchmarks</Text>
        <Text style={styles.pageSubtitle}>
          Evaluated on {fmtInt(ds.total)} total URLs, with {fmtInt(ds.test)} held-out test URLs.
        </Text>

        {/* Offline disclaimer */}
        <View style={styles.banner}>
          <Ionicons name="information-circle-outline" size={18} color="#60a5fa" />
          <Text style={styles.bannerText}>
            Metrics reflect offline batch evaluation on held-out test splits. They do not perform live network or reputation lookups.
          </Text>
        </View>

        {/* Section 1 */}
        <Text style={styles.sectionTitle}>Engine Comparison</Text>
        <View style={styles.card}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.table}>
              <HeaderRow />
              {ENGINES.map((e) => (
                <MetricRow key={e.key} label={e.label} sub={e.sub} data={e.data} />
              ))}
              <TouchableOpacity
                style={styles.toggle}
                onPress={() => setShowAblation((s) => !s)}
                activeOpacity={0.75}
              >
                <Text style={styles.toggleText}>Feature ablation (RF)</Text>
                <Ionicons name={showAblation ? 'chevron-up' : 'chevron-down'} size={16} color="#64748b" />
              </TouchableOpacity>
              {showAblation &&
                ABLATIONS.map((a) => <MetricRow key={a.key} label={a.label} data={a.data} indent />)}
            </View>
          </ScrollView>
        </View>

        {/* Section 2 */}
        <Text style={styles.sectionTitle}>Confusion Matrices</Text>
        <View style={[styles.card, styles.cardPad]}>
          <View style={styles.cmRow}>
            <ConfusionGrid title="V1 Primary" cm={metrics.v1_primary.confusion_matrix} />
            <ConfusionGrid title="RF Baseline" cm={metrics.rf_baseline.confusion_matrix} />
          </View>
          <View
            style={[
              styles.pill,
              hv.enable_arbitration
                ? { backgroundColor: 'rgba(34,197,94,0.12)', borderColor: 'rgba(34,197,94,0.35)' }
                : { backgroundColor: 'rgba(245,158,11,0.12)', borderColor: 'rgba(245,158,11,0.35)' },
            ]}
          >
            <Text style={[styles.pillText, { color: hv.enable_arbitration ? '#86efac' : '#fbbf24' }]}>
              Hybrid: val F1 {fmt3(hv.val_f1_v1)} (V1) → {fmt3(hv.val_f1_hybrid)} (hybrid) · arbitration{' '}
              {hv.enable_arbitration ? 'enabled' : 'disabled'}
            </Text>
          </View>
        </View>

        {/* Section 3 */}
        <Text style={styles.sectionTitle}>Top 10 Feature Importances</Text>
        <View style={[styles.card, styles.cardPad]}>
          {top10.map((f) => (
            <View key={f.name} style={styles.featRow}>
              <View style={styles.featHead}>
                <Text style={styles.featName} numberOfLines={1}>{f.name}</Text>
                <Text style={styles.featPct}>{(f.importance * 100).toFixed(1)}%</Text>
              </View>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${(f.importance / maxImp) * 100}%` }]} />
              </View>
            </View>
          ))}
        </View>

        {/* Section 4 */}
        <Text style={styles.sectionTitle}>Mutation Evasion Robustness</Text>
        <View style={styles.card}>
          <View style={[styles.robRow, styles.tableHead]}>
            <Text style={[styles.robName, styles.cellHead]}>Family</Text>
            <Text style={[styles.robCellWide, styles.cellHead]}>V1 mut.</Text>
            <Text style={[styles.robCellWide, styles.cellHead]}>RF mut.</Text>
          </View>
          {families.map((f, i) => (
            <View key={f.family} style={[styles.robRow, i > 0 && styles.robDivider]}>
              <Text style={styles.robName}>{f.family}</Text>
              <View style={styles.robCellWide}>
                <Text style={styles.robVal}>{pct(f.v1_mutated_rate)}</Text>
                <Delta pp={f.v1_degradation_pp} />
                <Text style={styles.robOrig}>orig {pct(f.v1_original_detection_rate)}</Text>
              </View>
              <View style={styles.robCellWide}>
                <Text style={styles.robVal}>{pct(f.rf_mutated_rate)}</Text>
                <Delta pp={f.rf_degradation_pp} />
                <Text style={styles.robOrig}>orig {pct(f.rf_original_detection_rate)}</Text>
              </View>
            </View>
          ))}
        </View>

        <Text style={styles.footer}>
          Detection rates are measured on mutated phishing URLs. Each engine is compared with its own original rate, in percentage points: − means fewer detected, + means more.
        </Text>
      </ScrollView>
    </LinearGradient>
  );
}

const NAME_W = 104;
const CELL_W = 56;

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 20 },

  back: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 24 },
  backText: { color: '#94a3b8', fontSize: 16 },

  pageTitle: {
    color: '#f1f5f9',
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  pageSubtitle: { color: '#64748b', fontSize: 14, lineHeight: 21, marginBottom: 20 },

  banner: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    backgroundColor: 'rgba(59,130,246,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(59,130,246,0.25)',
    borderLeftWidth: 3,
    borderLeftColor: '#f59e0b',
    borderRadius: 12,
    padding: 12,
    marginBottom: 28,
  },
  bannerText: { flex: 1, color: '#93c5fd', fontSize: 12, lineHeight: 18 },

  sectionTitle: {
    color: '#60a5fa',
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: 10,
  },

  card: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
    overflow: 'hidden',
    marginBottom: 28,
  },
  cardPad: { padding: 16 },

  // Table
  table: { paddingHorizontal: 12, paddingVertical: 6 },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  tableHead: { borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.07)' },
  ablationRow: { backgroundColor: 'rgba(255,255,255,0.03)', paddingVertical: 8 },
  nameCol: { width: NAME_W },
  cellName: { color: '#e2e8f0', fontSize: 13, fontWeight: '600' },
  cellNameSmall: { fontSize: 12, color: '#94a3b8', paddingLeft: 8 },
  cellSub: { color: '#475569', fontSize: 10, marginTop: 1 },
  cell: {
    width: CELL_W,
    textAlign: 'right',
    color: '#cbd5e1',
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  cellHead: {
    color: '#475569',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.05)',
  },
  toggleText: { color: '#94a3b8', fontSize: 12, fontWeight: '600' },

  // Confusion
  cmRow: { flexDirection: 'row', gap: 14 },
  cmBlock: { flex: 1 },
  cmTitle: { color: '#e2e8f0', fontSize: 13, fontWeight: '600', marginBottom: 8 },
  cmGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cmCell: {
    width: '48%',
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  cmValue: { fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  cmLabel: { color: '#64748b', fontSize: 10, fontWeight: '700', letterSpacing: 1, marginTop: 2 },
  pill: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 16,
  },
  pillText: { fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },

  // Features
  featRow: { marginBottom: 12 },
  featHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 },
  featName: { flex: 1, color: '#e2e8f0', fontSize: 12, fontFamily: 'monospace' },
  featPct: { color: '#94a3b8', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: '#3b82f6' },

  // Robustness
  robRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12 },
  robDivider: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.05)' },
  robName: { flex: 1, color: '#e2e8f0', fontSize: 12, fontWeight: '600', paddingRight: 6 },
  robCellWide: { width: 72, alignItems: 'flex-end' },
  robOrig: { color: '#64748b', fontSize: 10, fontVariant: ['tabular-nums'], textAlign: 'right' },
  robVal: { color: '#cbd5e1', fontSize: 12, fontVariant: ['tabular-nums'], textAlign: 'right' },
  delta: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'right' },

  footer: { color: '#334155', fontSize: 12, textAlign: 'center', lineHeight: 18 },
});
