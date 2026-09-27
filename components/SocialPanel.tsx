import { useState } from 'react';
import { StyleSheet, View, Text, TextInput, TouchableOpacity } from 'react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { Card, SectionHeader, Badge, ProgressBar } from '@/components/ui';
import { useStudentData } from '@/lib/useStudentData';
import type { ChallengeMetric, ChallengeRow, FriendRow } from '@/lib/types';
import { userMessage } from '@/lib/errors';

const METRICS: { id: ChallengeMetric; label: string; unit: string; targets: number[] }[] = [
  { id: 'sessions', label: 'Sessions', unit: 'sessions', targets: [3, 5, 10] },
  { id: 'study_minutes', label: 'Study minutes', unit: 'minutes', targets: [60, 150, 300] },
  { id: 'correct_answers', label: 'Correct answers', unit: 'correct answers', targets: [20, 50, 100] },
];
const DURATIONS = [3, 7, 14];

interface SocialPanelProps {
  friendCode: string;
  friends: FriendRow[];
  challenges: ChallengeRow[];
  onChanged: () => void;
}

/**
 * Friends and study challenges. Everything goes through server functions:
 * students find each other only by friend code, and challenge progress is
 * computed from recorded study sessions (it never affects Scholar Score).
 */
export function SocialPanel({ friendCode, friends, challenges, onChanged }: SocialPanelProps) {
  const data = useStudentData();
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [metric, setMetric] = useState<ChallengeMetric>('sessions');
  const [target, setTarget] = useState(3);
  const [days, setDays] = useState(7);
  const [invited, setInvited] = useState<string[]>([]);

  const accepted = friends.filter((f) => f.direction === 'friends');
  const incoming = friends.filter((f) => f.direction === 'incoming');
  const outgoing = friends.filter((f) => f.direction === 'outgoing');
  const metricConfig = METRICS.find((m) => m.id === metric)!;

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ text: success, error: false });
      onChanged();
    } catch (e) {
      setMessage({ text: userMessage(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <SectionHeader title="Friends" subtitle={`${accepted.length} connection${accepted.length === 1 ? '' : 's'}`} />
      <Card padding={Spacing.md} style={styles.block}>
        <Text style={styles.label}>Your friend code</Text>
        <Text style={styles.friendCode} testID="my-friend-code" selectable>
          {friendCode}
        </Text>
        <Text style={styles.hint}>Share it with classmates. Only your name, country and Scholar Score are shared with friends.</Text>
        <View style={styles.addRow}>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={(t) => setCode(t.toUpperCase())}
            placeholder="Friend code"
            placeholderTextColor={Colors.neutral[400]}
            autoCapitalize="characters"
            autoCorrect={false}
            accessibilityLabel="Friend code"
          />
          <TouchableOpacity
            style={[styles.smallButton, (busy || !code.trim()) && styles.disabled]}
            disabled={busy || !code.trim()}
            onPress={() =>
              run(async () => {
                await data.sendFriendRequest(code.trim());
                setCode('');
              }, 'Friend request sent.')
            }
          >
            <Text style={styles.smallButtonText}>ADD</Text>
          </TouchableOpacity>
        </View>
        {message ? (
          <Text style={[styles.message, message.error && styles.messageError]}>{message.text}</Text>
        ) : null}
      </Card>

      {incoming.length > 0 ? (
        <Card padding={Spacing.sm} style={styles.block}>
          <Text style={styles.cardTitle}>Requests</Text>
          {incoming.map((f) => (
            <View key={f.friendship_id} style={styles.row}>
              <Text style={styles.rowName}>{f.display_name}</Text>
              <View style={styles.rowActions}>
                <TouchableOpacity
                  style={styles.smallButton}
                  disabled={busy}
                  onPress={() => run(() => data.respondFriendRequest(f.friendship_id, true), `You and ${f.display_name} are now friends.`)}
                >
                  <Text style={styles.smallButtonText}>ACCEPT</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.ghostButton}
                  disabled={busy}
                  onPress={() => run(() => data.respondFriendRequest(f.friendship_id, false), 'Request declined.')}
                >
                  <Text style={styles.ghostButtonText}>DECLINE</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      <Card padding={Spacing.sm} style={styles.block}>
        {accepted.length === 0 && outgoing.length === 0 ? <Text style={styles.empty}>No friends yet.</Text> : null}
        {accepted.map((f) => (
          <View key={f.friendship_id} style={styles.row}>
            <View style={styles.rowInfo}>
              <Text style={styles.rowName}>{f.display_name}</Text>
              <Text style={styles.rowMeta}>
                Scholar Score {Number(f.scholar_score ?? 0).toFixed(1)} · {f.streak ?? 0} day streak
              </Text>
            </View>
            <TouchableOpacity
              style={styles.ghostButton}
              disabled={busy}
              onPress={() => run(() => data.removeFriend(f.friendship_id), `${f.display_name} removed.`)}
            >
              <Text style={styles.ghostButtonText}>REMOVE</Text>
            </TouchableOpacity>
          </View>
        ))}
        {outgoing.map((f) => (
          <View key={f.friendship_id} style={styles.row}>
            <View style={styles.rowInfo}>
              <Text style={styles.rowName}>{f.display_name}</Text>
              <Badge label="PENDING" size="sm" backgroundColor={Colors.warning[100]} color={Colors.warning[700]} />
            </View>
            <TouchableOpacity
              style={styles.ghostButton}
              disabled={busy}
              onPress={() => run(() => data.removeFriend(f.friendship_id), 'Request cancelled.')}
            >
              <Text style={styles.ghostButtonText}>CANCEL</Text>
            </TouchableOpacity>
          </View>
        ))}
      </Card>

      <SectionHeader
        title="Challenges"
        subtitle="Academic goals with friends — they never change Scholar Score"
        action={creating ? 'Close' : 'New'}
        onAction={() => setCreating(!creating)}
      />
      {creating ? (
        <Card padding={Spacing.md} style={styles.block}>
          <Text style={styles.label}>Goal</Text>
          <View style={styles.chips}>
            {METRICS.map((m) => (
              <TouchableOpacity
                key={m.id}
                style={[styles.chip, metric === m.id && styles.chipSelected]}
                onPress={() => {
                  setMetric(m.id);
                  setTarget(m.targets[0]);
                }}
              >
                <Text style={[styles.chipText, metric === m.id && styles.chipTextSelected]}>{m.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.label}>Target</Text>
          <View style={styles.chips}>
            {metricConfig.targets.map((t) => (
              <TouchableOpacity key={t} style={[styles.chip, target === t && styles.chipSelected]} onPress={() => setTarget(t)}>
                <Text style={[styles.chipText, target === t && styles.chipTextSelected]}>
                  {t} {metricConfig.unit}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.label}>Duration</Text>
          <View style={styles.chips}>
            {DURATIONS.map((d) => (
              <TouchableOpacity key={d} style={[styles.chip, days === d && styles.chipSelected]} onPress={() => setDays(d)}>
                <Text style={[styles.chipText, days === d && styles.chipTextSelected]}>{d} days</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.label}>Invite friends</Text>
          {accepted.length === 0 ? <Text style={styles.hint}>Add friends to invite them.</Text> : null}
          <View style={styles.chips}>
            {accepted.map((f) => {
              const on = invited.includes(f.friendship_id);
              return (
                <TouchableOpacity
                  key={f.friendship_id}
                  style={[styles.chip, on && styles.chipSelected]}
                  onPress={() =>
                    setInvited((prev) => (on ? prev.filter((x) => x !== f.friendship_id) : [...prev, f.friendship_id]))
                  }
                >
                  <Text style={[styles.chipText, on && styles.chipTextSelected]}>{f.display_name}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TouchableOpacity
            style={[styles.primaryButton, busy && styles.disabled]}
            disabled={busy}
            onPress={() =>
              run(async () => {
                await data.createChallenge({
                  title: `${target} ${metricConfig.unit} in ${days} days`,
                  metric,
                  target,
                  subjectId: null,
                  durationDays: days,
                  inviteFriendshipIds: invited,
                });
                setCreating(false);
                setInvited([]);
              }, 'Challenge created.')
            }
          >
            <Text style={styles.primaryButtonText}>CREATE CHALLENGE</Text>
          </TouchableOpacity>
        </Card>
      ) : null}

      <View style={styles.block}>
        {challenges.length === 0 ? (
          <Card padding={Spacing.md}>
            <Text style={styles.empty}>No challenges yet.</Text>
          </Card>
        ) : null}
        {challenges.map((c) => {
          const unit = METRICS.find((m) => m.id === c.metric)?.unit ?? '';
          return (
            <Card key={c.id} padding={Spacing.md} style={styles.challengeCard}>
              <View style={styles.row}>
                <Text style={styles.cardTitle}>{c.title}</Text>
                <Badge
                  label={c.state.toUpperCase()}
                  size="sm"
                  backgroundColor={c.state === 'active' ? Colors.success[100] : Colors.neutral[100]}
                  color={c.state === 'active' ? Colors.success[700] : Colors.neutral[600]}
                />
              </View>
              <Text style={styles.rowMeta}>
                Goal: {c.target} {unit}
                {c.subject ? ` in ${c.subject}` : ''} · ends{' '}
                {new Date(c.ends_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
              </Text>
              {c.participants.map((p) => (
                <View key={`${c.id}-${p.display_name}`} style={styles.participant}>
                  <Text style={styles.rowName}>
                    {p.display_name}
                    {p.is_me ? ' (You)' : ''}
                    {p.reached ? ' ✓' : ''}
                  </Text>
                  {p.status === 'joined' ? (
                    <ProgressBar
                      value={p.progress ?? 0}
                      max={c.target}
                      color={p.reached ? Colors.success[500] : Colors.primary[500]}
                      height={5}
                      showValue
                      label={`${p.progress ?? 0} / ${c.target} ${unit}`}
                    />
                  ) : (
                    <Text style={styles.rowMeta}>Invited</Text>
                  )}
                </View>
              ))}
              {c.my_status === 'invited' && c.state === 'active' ? (
                <View style={styles.rowActions}>
                  <TouchableOpacity
                    style={styles.smallButton}
                    disabled={busy}
                    onPress={() => run(() => data.respondChallenge(c.id, true), 'Challenge joined.')}
                  >
                    <Text style={styles.smallButtonText}>JOIN</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.ghostButton}
                    disabled={busy}
                    onPress={() => run(() => data.respondChallenge(c.id, false), 'Challenge declined.')}
                  >
                    <Text style={styles.ghostButtonText}>DECLINE</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              {c.is_creator && c.state === 'active' ? (
                <TouchableOpacity
                  style={[styles.ghostButton, styles.finishButton]}
                  disabled={busy}
                  onPress={() => run(() => data.finishChallenge(c.id), 'Challenge finished.')}
                >
                  <Text style={styles.ghostButtonText}>FINISH CHALLENGE</Text>
                </TouchableOpacity>
              ) : null}
            </Card>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginBottom: Spacing.md },
  label: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 12,
    color: Colors.neutral[600],
    marginTop: Spacing.sm,
    marginBottom: 6,
  },
  friendCode: { fontFamily: Typography.fontFamilyBold, fontSize: 22, color: Colors.primary[700], letterSpacing: 2 },
  hint: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500], marginTop: 4, lineHeight: 17 },
  addRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md, alignItems: 'center' },
  input: {
    flex: 1,
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 15,
    color: Colors.neutral[900],
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    backgroundColor: Colors.neutral[50],
  },
  message: { fontFamily: Typography.fontFamilyMedium, fontSize: 12, color: Colors.success[700], marginTop: Spacing.sm },
  messageError: { color: Colors.error[600] },
  cardTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[900], flexShrink: 1 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: Spacing.xs,
    gap: Spacing.sm,
  },
  rowInfo: { flex: 1, gap: 2 },
  rowName: { fontFamily: Typography.fontFamilySemiBold, fontSize: 14, color: Colors.neutral[900] },
  rowMeta: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500] },
  rowActions: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm },
  empty: { fontFamily: Typography.fontFamilyRegular, fontSize: 13, color: Colors.neutral[500], padding: Spacing.xs },
  smallButton: {
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.md,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  smallButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 12, color: Colors.neutral[0], letterSpacing: 0.5 },
  ghostButton: {
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  ghostButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 12, color: Colors.neutral[600], letterSpacing: 0.5 },
  finishButton: { alignSelf: 'flex-start', marginTop: Spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    backgroundColor: Colors.neutral[0],
  },
  chipSelected: { borderColor: Colors.primary[500], backgroundColor: Colors.primary[50] },
  chipText: { fontFamily: Typography.fontFamilyMedium, fontSize: 12, color: Colors.neutral[600] },
  chipTextSelected: { color: Colors.primary[700] },
  primaryButton: {
    marginTop: Spacing.md,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 13, color: Colors.neutral[0], letterSpacing: 0.5 },
  challengeCard: { marginBottom: Spacing.sm },
  participant: { marginTop: Spacing.sm, gap: 4 },
  disabled: { opacity: 0.5 },
});
