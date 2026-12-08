import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FactorEffect, ModelAnalysis, ModelFactor } from '../services/modelAnalysis';

const EFFECT_ICON: Record<FactorEffect, { name: React.ComponentProps<typeof Ionicons>['name']; color: string }> = {
  raises: { name: 'arrow-up-circle',   color: '#f97316' },
  lowers: { name: 'arrow-down-circle', color: '#22c55e' },
  none:   { name: 'remove-circle',     color: '#64748b' },
};

const FactorItem = ({ factor }: { factor: ModelFactor }) => {
  const [open, setOpen] = useState(false);
  const { name, color } = EFFECT_ICON[factor.effect];

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => setOpen((o) => !o)}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
    >
      <View style={styles.header}>
        <Ionicons name={name} size={20} color={color} />
        <Text style={[styles.title, { color }]}>{factor.label}</Text>
        <View style={[styles.badge, { backgroundColor: `${color}22`, borderColor: `${color}55` }]}>
          <Text style={[styles.badgeText, { color }]}>{factor.effectText.toUpperCase()}</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color="#60a5fa" />
      </View>
      <Text style={styles.description}>
        This URL: {factor.value} · {factor.points} points
      </Text>
      {open && <Text style={styles.explanation}>{factor.description}</Text>}
    </TouchableOpacity>
  );
};

export const ModelAnalysisSection = ({ analysis }: { analysis: ModelAnalysis }) => (
  <View>
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>Model Analysis</Text>
      <Text style={styles.sectionTag}>Experimental</Text>
    </View>

    <View style={styles.card}>
      <Text style={styles.score}>Model score: {analysis.score}/100</Text>
      <Text style={styles.description}>{analysis.verdictNote}</Text>
    </View>

    {analysis.factors.map((factor) => (
      <FactorItem key={factor.name} factor={factor} />
    ))}

    <Text style={styles.footnote}>
      Points show how far each factor moved the model score for this URL. Only the five
      largest are listed, so they do not add up to the score.
    </Text>
  </View>
);

// Mirrors the section header and BreakdownItem card used by the heuristic findings.
const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 28,
    marginBottom: 14,
  },
  sectionTitle: { color: '#f1f5f9', fontSize: 17, fontWeight: '700' },
  sectionTag: { color: '#64748b', fontSize: 12 },
  card: {
    padding: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  score: { color: '#f1f5f9', fontSize: 15, fontWeight: '600', marginBottom: 8 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
    flexWrap: 'wrap',
  },
  title: { fontSize: 15, fontWeight: '600', flex: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, borderWidth: 1 },
  badgeText: { fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  description: { color: '#94a3b8', fontSize: 13, lineHeight: 20 },
  explanation: { color: '#cbd5e1', fontSize: 13, lineHeight: 20, marginTop: 8 },
  footnote: { color: '#64748b', fontSize: 11, lineHeight: 16 },
});
