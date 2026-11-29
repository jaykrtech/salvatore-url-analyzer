import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { MlPrediction } from '../services/mlEngine';

interface MlPredictionCardProps {
  mlResult: MlPrediction;
  expanded: boolean;
  onToggle: () => void;
}

export const formatFeatureName = (name: string): string => {
  const words = name.replace(/^(is|has)_/, '').split('_');
  const label = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return /^(is|has)_/.test(name) ? `${label}?` : label;
};

const formatValue = (v: number): string =>
  Number.isInteger(v) ? String(v) : v.toFixed(3);

export const MlPredictionCard = ({
  mlResult,
  expanded,
  onToggle,
}: MlPredictionCardProps) => {
  const progress = useSharedValue(expanded ? 1 : 0);
  const [bodyHeight, setBodyHeight] = useState(0);
  const heightSv = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(expanded ? 1 : 0, { duration: 280 });
  }, [expanded, progress]);

  useEffect(() => {
    heightSv.value = bodyHeight;
  }, [bodyHeight, heightSv]);

  const drawerStyle = useAnimatedStyle(() => ({
    height: progress.value * heightSv.value,
    opacity: progress.value,
    overflow: 'hidden',
  }));

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${progress.value * 180}deg` }],
  }));

  const maxAbs = Math.max(
    0.0001,
    ...mlResult.topFeatures.map((f) => Math.abs(f.contribution)),
  );

  return (
    <View style={styles.card}>
      <TouchableOpacity style={styles.header} onPress={onToggle} activeOpacity={0.7}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>ML Classifier Breakdown</Text>
          <Text style={styles.meta}>
            Phishing probability {(mlResult.probability * 100).toFixed(1)}% ·{' '}
            {mlResult.latencyMs.toFixed(2)} ms
          </Text>
        </View>
        <Animated.View style={chevronStyle}>
          <Ionicons name="chevron-down" size={20} color="#94a3b8" />
        </Animated.View>
      </TouchableOpacity>

      <Animated.View style={drawerStyle}>
        {/* Absolutely positioned so its natural height can be measured while collapsed */}
        <View
          style={styles.body}
          onLayout={(e) => setBodyHeight(e.nativeEvent.layout.height)}
        >
          <Text style={styles.sectionLabel}>Top contributing features</Text>
          {mlResult.topFeatures.map((f) => {
            const positive = f.contribution >= 0;
            const color = positive ? '#ef4444' : '#22c55e';
            const widthPct = Math.max(4, (Math.abs(f.contribution) / maxAbs) * 100);
            return (
              <View key={f.name} style={styles.featureRow}>
                <View style={styles.featureTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.featureName}>{formatFeatureName(f.name)}</Text>
                    <Text style={styles.featureValue}>
                      Value: {formatValue(f.featureValue)}
                    </Text>
                  </View>
                  <Text style={[styles.delta, { color }]}>
                    {positive ? '+' : '-'}
                    {Math.abs(f.contribution).toFixed(2)}
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${widthPct}%`, backgroundColor: color },
                    ]}
                  />
                </View>
              </View>
            );
          })}
          <Text style={styles.footnote}>
            Red pushes toward phishing, green toward legitimate (mean Saabas contribution).
          </Text>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    width: '100%',
    marginBottom: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  header: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  title: { color: '#f1f5f9', fontSize: 15, fontWeight: '700' },
  meta: { color: '#94a3b8', fontSize: 12, marginTop: 3 },
  body: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 14, paddingBottom: 14 },
  sectionLabel: {
    color: '#64748b',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  featureRow: { marginBottom: 12 },
  featureTop: { flexDirection: 'row', alignItems: 'center' },
  featureName: { color: '#e2e8f0', fontSize: 14, fontWeight: '600' },
  featureValue: { color: '#64748b', fontSize: 12, marginTop: 2 },
  delta: { fontSize: 16, fontWeight: '800' },
  barTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginTop: 6,
    overflow: 'hidden',
  },
  barFill: { height: 5, borderRadius: 3 },
  footnote: { color: '#475569', fontSize: 11, lineHeight: 16 },
});
