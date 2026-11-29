import { useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AnalysisReport } from '../services/urlAnalyzer';
import { RiskCard } from '../components/RiskCard';
import { BreakdownItem } from '../components/BreakdownItem';
import { BrandImpersonationCard } from '../components/BrandImpersonationCard';
import { PathAnalysisCard } from '../components/PathAnalysisCard';
import { HybridVerdictCard } from '../components/HybridVerdictCard';
import { MlPredictionCard, formatFeatureName } from '../components/MlPredictionCard';
import * as Clipboard from 'expo-clipboard';
import { extractFeatures } from '../services/featureExtractor';
import { predictUrlMl, computeHybridVerdict } from '../services/mlEngine';

export default function ResultScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { report: reportStr } = useLocalSearchParams<{ report: string }>();

  const report = useMemo<AnalysisReport | null>(
    () => (reportStr ? JSON.parse(reportStr) : null),
    [reportStr],
  );
  const reportUrl = report?.url;
  const features = useMemo(
    () => (reportUrl ? extractFeatures(reportUrl) : null),
    [reportUrl],
  );
  const mlResult = useMemo(
    () => (features ? predictUrlMl(features) : null),
    [features],
  );
  const hybridVerdict = useMemo(
    () => (report && mlResult ? computeHybridVerdict(report, mlResult) : null),
    [report, mlResult],
  );

  const scrollRef = useRef<ScrollView>(null);
  const heuristicsY = useRef(0);
  const mlY = useRef(0);
  const [mlOpen, setMlOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!report || !mlResult || !hybridVerdict) return null;

  const scrollTo = (y: number) =>
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });

  const handleMlTile = () => {
    setMlOpen((o) => !o);
    scrollTo(mlY.current);
  };

  const handleCopy = async () => {
    const signals = [
      ...report.findings,
      ...report.impersonation,
      ...report.pathAnalysis,
    ].map((r) => `  - ${r.label}`);
    const lines = [
      'SALVATORE Dual Report',
      `URL: ${report.url}`,
      `Hybrid Verdict: ${hybridVerdict.riskLevel} (${
        hybridVerdict.source === 'ml_arbitrated' ? 'ML Arbitrated' : 'V1 Authoritative'
      })`,
      `V1 Score: ${report.score.totalScore}/100 (${report.score.riskLevel})`,
      `ML Probability: ${(mlResult.probability * 100).toFixed(1)}% (${mlResult.confidence} confidence)`,
      'Top 3 ML Features:',
      ...mlResult.topFeatures.map(
        (f) =>
          `  - ${formatFeatureName(f.name)} = ${f.featureValue} (${
            f.contribution >= 0 ? '+' : '-'
          }${Math.abs(f.contribution).toFixed(2)})`,
      ),
      'Triggered V1 Signals:',
      ...(signals.length ? signals : ['  (none)']),
    ];
    await Clipboard.setStringAsync(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const totalFindings =
    report.findings.length +
    report.impersonation.length +
    report.pathAnalysis.length;

  return (
    <LinearGradient colors={['#0f172a', '#064e3b']} style={styles.container}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 40 },
        ]}
      >
        {/* ── Back ─────────────────────────── */}
        <TouchableOpacity style={styles.back} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color="#94a3b8" />
          <Text style={styles.backText}>Back to Scanner</Text>
        </TouchableOpacity>

        {/* ── Target URL ───────────────────── */}
        <View style={styles.urlBox}>
          <Text style={styles.urlLabel}>Analysis Target</Text>
          <Text style={styles.urlValue} numberOfLines={3}>
            {report.url}
          </Text>
        </View>

        {/* ── Risk Summary Card ────────────── */}
        <RiskCard
          level={report.score.riskLevel}
          score={report.score.totalScore}
          color={report.score.color}
          confidence={report.score.confidence}
        />

        {/* ── V2 Hybrid Verdict + ML Drawer ── */}
        <HybridVerdictCard
          report={report}
          mlResult={mlResult}
          hybridVerdict={hybridVerdict}
          onPressV1={() => scrollTo(heuristicsY.current)}
          onPressMl={handleMlTile}
        />
        <View onLayout={(e) => { mlY.current = e.nativeEvent.layout.y; }}>
          <MlPredictionCard
            mlResult={mlResult}
            expanded={mlOpen}
            onToggle={() => setMlOpen((o) => !o)}
          />
        </View>

        {/* ── Suppression Context (if applicable) */}
        {report.suppression.explanation && (
          <View style={styles.suppressionBox}>
            <Ionicons name="shield-checkmark" size={20} color="#3b82f6" />
            <Text style={styles.suppressionText}>
              {report.suppression.explanation}
            </Text>
          </View>
        )}

        {/* ── Brand Impersonation (if detected) */}
        {report.impersonation.length > 0 && (
          <BrandImpersonationCard signals={report.impersonation} />
        )}

        {/* ── Path Semantics (if detected) */}
        {report.pathAnalysis.length > 0 && (
          <PathAnalysisCard signals={report.pathAnalysis} />
        )}

        {/* ── Structural & Entropy Findings ──────────── */}
        <View
          style={styles.sectionHeader}
          onLayout={(e) => { heuristicsY.current = e.nativeEvent.layout.y; }}
        >
          <Text style={styles.sectionTitle}>Structural Heuristics</Text>
          <Text style={styles.sectionCount}>
            {report.findings.length} triggered
          </Text>
        </View>

        {report.findings.map((finding) => (
          <BreakdownItem key={finding.id} finding={finding} />
        ))}

        {/* ── Safe state ───────────────────── */}
        {totalFindings === 0 && (
          <View style={styles.safeBox}>
            <Ionicons name="checkmark-done-circle" size={56} color="#22c55e" />
            <Text style={styles.safeTitle}>No Indicators Detected</Text>
            <Text style={styles.safeSubtitle}>
              No structural anomalies or impersonation signals were found.
            </Text>
          </View>
        )}

        {/* ── Action Bar ───────────────────── */}
        <View style={styles.actionBar}>
          <TouchableOpacity style={styles.actionBtn} onPress={() => router.push('/benchmarks' as never)/* typed routes regenerate on next expo start */}>
            <Ionicons name="stats-chart" size={18} color="#10b981" />
            <Text style={styles.actionText}>Model Benchmarks</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionBtn} onPress={() => router.push('/threat-info')}>
            <Ionicons name="book" size={18} color="#10b981" />
            <Text style={styles.actionText}>Threat Encyclopedia</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionBtn} onPress={handleCopy}>
            <Ionicons
              name={copied ? 'checkmark-circle' : 'copy'}
              size={18}
              color={copied ? '#22c55e' : '#10b981'}
            />
            <Text style={styles.actionText}>{copied ? 'Copied' : 'Copy Dual Report'}</Text>
          </TouchableOpacity>
        </View>

        {/* ── Disclaimer ───────────────────── */}
        <View style={styles.disclaimer}>
          <Text style={styles.disclaimerText}>
            This assessment measures deviation from patterns associated with
            trustworthy URLs. It does not guarantee safety or maliciousness.
            Always verify links through official channels.
          </Text>
        </View>
      </ScrollView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 22 },

  back: { flexDirection: 'row', alignItems: 'center', marginBottom: 24, gap: 8 },
  backText: { color: '#94a3b8', fontSize: 16 },

  urlBox: { marginBottom: 20 },
  urlLabel: {
    color: '#475569',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: 6,
  },
  urlValue: { color: '#cbd5e1', fontSize: 15, fontWeight: '500', lineHeight: 22 },

  suppressionBox: {
    flexDirection: 'row',
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    borderColor: 'rgba(59, 130, 246, 0.4)',
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginTop: 16,
    gap: 12,
    alignItems: 'flex-start',
  },
  suppressionText: {
    flex: 1,
    color: '#93c5fd',
    fontSize: 13,
    lineHeight: 20,
  },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 28,
    marginBottom: 14,
  },
  sectionTitle: { color: '#f1f5f9', fontSize: 17, fontWeight: '700' },
  sectionCount: { color: '#64748b', fontSize: 12 },

  safeBox: {
    alignItems: 'center',
    paddingVertical: 48,
    gap: 12,
  },
  safeTitle: { color: '#22c55e', fontSize: 18, fontWeight: '700' },
  safeSubtitle: {
    color: '#64748b',
    fontSize: 14,
    textAlign: 'center',
    maxWidth: 280,
    lineHeight: 20,
  },

  actionBar: { marginTop: 28, gap: 10 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  actionText: { color: '#e2e8f0', fontSize: 15, fontWeight: '600' },

  disclaimer: {
    marginTop: 36,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.05)',
  },
  disclaimerText: {
    color: '#475569',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 19,
  },
});
