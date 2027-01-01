import { settledStages, type RevisionWeek, type SettledCounts, type SettledStage } from '@memorylab/core';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';

import { barText, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { plural } from '@/decks/library';
import { fonts, useColors, type Colors } from '@/theme';

const tallestBar = 64;

export function ThisWeek({ week }: { week: RevisionWeek }) {
  const colors = useColors();
  const large = useLargeText();
  const highest = Math.max(1, ...week.days.map((day) => day.count));
  const soFar = week.days.filter((day) => !day.future).map((day) => `${day.name} ${day.count}`);
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.top}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          This week
        </Text>
        <Text style={[styles.detail, { color: colors.secondary }]}>{week.range}</Text>
      </View>
      <View style={[styles.stats, large && styles.stackedStats]}>
        <Stat count={week.captured} done="captured" large={large} />
        <Stat count={week.revised} done="revised" large={large} />
      </View>
      <View style={styles.chart}>
        <Text style={[styles.overline, { color: colors.secondary }]}>Notes revised per day</Text>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Notes revised per day this week: ${soFar.join(', ')} so far`}
          style={styles.bars}
        >
          {week.days.map((day) => (
            <View key={day.name} style={styles.bar}>
              <Text {...barText} style={[styles.barText, { color: day.today ? colors.ink : colors.secondary }]}>
                {day.future ? '' : day.count}
              </Text>
              <View
                style={[
                  styles.barFill,
                  day.future
                    ? [styles.barToCome, { borderColor: colors.strongBorder }]
                    : {
                        height: Math.round((day.count / highest) * tallestBar),
                        backgroundColor: day.today ? colors.accent : colors.radio,
                      },
                ]}
              />
              <Text
                {...barText}
                style={[
                  styles.barText,
                  { color: day.today ? colors.ink : colors.secondary },
                  day.today && { fontFamily: fonts.bodyBold },
                ]}
              >
                {day.name[0]}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

function Stat({ count, done, large }: { count: number; done: string; large: boolean }) {
  const colors = useColors();
  return (
    <View
      accessible
      accessibilityLabel={`${plural(count, 'note')} ${done} this week`}
      style={[styles.tile, !large && styles.grow, { backgroundColor: colors.background }]}
    >
      <Text style={[styles.statCount, { color: colors.ink }]}>{count}</Text>
      <Text style={[styles.detail, { color: colors.body }]}>{`Notes ${done}`}</Text>
    </View>
  );
}

const stageColors = (colors: Colors): Record<SettledStage, string> => ({
  new: colors.chartNew,
  learning: colors.chartLearning,
  young: colors.accent,
  mature: colors.chartMature,
});

export function YourNotes({ settled, count }: { settled: SettledCounts; count: number }) {
  const colors = useColors();
  const large = useLargeText();
  const fill = stageColors(colors);
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
          Your notes
        </Text>
        <Text style={[styles.detail, { color: colors.secondary }]}>
          How firmly each note has settled, from new to mature.
        </Text>
      </View>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${plural(count, 'note')}: ${settled.new} new, ${settled.learning} learning, ${settled.young} young and ${settled.mature} mature`}
        style={styles.ring}
      >
        <Ring settled={settled} count={count} fill={fill} />
        <Text {...barText} style={[styles.ringCount, { color: colors.ink }]}>
          {count}
        </Text>
        <Text {...barText} style={[styles.ringLabel, { color: colors.secondary }]}>
          {count === 1 ? 'note' : 'notes'}
        </Text>
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.stages}>
        {settledStages.map(({ key, name, detail }) => (
          <View
            key={key}
            style={[styles.tile, styles.stage, large && styles.wholeRow, { backgroundColor: colors.background }]}
          >
            <View style={styles.stageTop}>
              <View style={[styles.stageSwatch, { backgroundColor: fill[key], borderColor: colors.strongBorder }]} />
              <Text style={[styles.stageName, { color: colors.ink }]}>{name}</Text>
              <Text style={[styles.stageCount, { color: colors.ink }]}>{settled[key]}</Text>
            </View>
            <Text style={[styles.detail, { color: colors.secondary }]}>{detail}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const ringSize = 148;
const ringWidth = 24;
const radius = (ringSize - ringWidth) / 2;
const around = 2 * Math.PI * radius;

function Ring({ settled, count, fill }: { settled: SettledCounts; count: number; fill: Record<SettledStage, string> }) {
  const circle = { cx: ringSize / 2, cy: ringSize / 2, r: radius, fill: 'none', strokeWidth: ringWidth };
  const before = (stage: number) => settledStages.slice(0, stage).reduce((sum, { key }) => sum + settled[key], 0);
  return (
    <Svg width={ringSize} height={ringSize} style={StyleSheet.absoluteFill}>
      <G rotation={-90} origin={`${ringSize / 2}, ${ringSize / 2}`}>
        {count === 0 && <Circle {...circle} stroke={fill.new} />}
        {settledStages.map(
          ({ key }, stage) =>
            settled[key] > 0 && (
              <Circle
                key={key}
                {...circle}
                stroke={fill[key]}
                strokeDasharray={[(settled[key] / count) * around, around]}
                strokeDashoffset={-(before(stage) / count) * around}
              />
            ),
        )}
      </G>
    </Svg>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 18,
    gap: 16,
  },
  top: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  detail: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  stats: {
    flexDirection: 'row',
    gap: 10,
  },
  stackedStats: {
    flexDirection: 'column',
  },
  tile: {
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 2,
  },
  grow: {
    flex: 1,
  },
  statCount: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  chart: {
    gap: 10,
  },
  overline: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  bar: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  barText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
  },
  barFill: {
    width: '100%',
    maxWidth: 26,
    minHeight: 4,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  barToCome: {
    height: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  ring: {
    width: ringSize,
    height: ringSize,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCount: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  ringLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  stages: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  stage: {
    flexGrow: 1,
    flexBasis: '45%',
  },
  wholeRow: {
    flexBasis: '100%',
  },
  stageTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stageSwatch: {
    width: 12,
    height: 12,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stageName: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  stageCount: {
    marginLeft: 'auto',
    fontFamily: fonts.display,
    fontSize: 18,
  },
});
