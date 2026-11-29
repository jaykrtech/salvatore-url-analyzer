import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { HybridVerdict, MlPrediction } from '../services/mlEngine';
import { AnalysisReport } from '../services/urlAnalyzer';
import { RiskLevel } from '../services/scoringEngine';

export const RISK_COLORS: Record<RiskLevel, string> = {
  Critical: '#ef4444',
  High: '#f97316',
  Moderate: '#eab308',
  Low: '#22c55e',
};

interface HybridVerdictCardProps {
  report: AnalysisReport;
  mlResult: MlPrediction;
  hybridVerdict: HybridVerdict;
  onPressV1: () => void;
  onPressMl: () => void;
}

export const HybridVerdictCard = ({
  report,
  mlResult,
  hybridVerdict,
  onPressV1,
  onPressMl,
}: HybridVerdictCardProps) => {
  const verdictColor = RISK_COLORS[hybridVerdict.riskLevel];
  const arbitrated = hybridVerdict.source === 'ml_arbitrated';
  const sourceLabel = arbitrated
    ? `ML Arbitrated · ${mlResult.confidence} confidence`
    : `V1 Authoritative · ${report.score.confidence} confidence`;

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={[styles.badge, { backgroundColor: verdictColor }]}>
          <Text style={styles.badgeText}>
            Hybrid: {hybridVerdict.riskLevel.toUpperCase()}
          </Text>
        </View>
        <View style={styles.pill}>
          <Text style={styles.pillText} numberOfLines={1}>
            {sourceLabel}
          </Text>
        </View>
      </View>

      <View style={styles.tiles}>
        <TouchableOpacity
          style={[styles.tile, { borderColor: report.score.color }]}
          onPress={onPressV1}
          activeOpacity={0.7}
        >
          <Text style={styles.tileLabel}>V1 Heuristic</Text>
          <Text style={[styles.tileValue, { color: report.score.color }]}>
            {report.score.totalScore}/100
          </Text>
          <Text style={styles.tileSub}>{report.score.riskLevel}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tile,
            { borderColor: mlResult.isMalicious ? '#ef4444' : '#22c55e' },
          ]}
          onPress={onPressMl}
          activeOpacity={0.7}
        >
          <Text style={styles.tileLabel}>ML Random Forest</Text>
          <Text
            style={[
              styles.tileValue,
              { color: mlResult.isMalicious ? '#ef4444' : '#22c55e' },
            ]}
          >
            {(mlResult.probability * 100).toFixed(1)}%
          </Text>
          <Text style={styles.tileSub}>{mlResult.confidence} confidence</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    width: '100%',
    marginTop: 4,
    marginBottom: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    gap: 12,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  badgeText: { color: 'white', fontSize: 13, fontWeight: '800', letterSpacing: 0.8 },
  pill: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    backgroundColor: 'rgba(148,163,184,0.15)',
  },
  pillText: { color: '#94a3b8', fontSize: 11, fontWeight: '600' },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: {
    flex: 1,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: 'rgba(15,23,42,0.5)',
  },
  tileLabel: {
    color: '#64748b',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  tileValue: { fontSize: 22, fontWeight: '800' },
  tileSub: { color: '#94a3b8', fontSize: 12, marginTop: 2 },
});
