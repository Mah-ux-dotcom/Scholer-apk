import { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  RefreshControl,
  Modal,
  Linking,
} from 'react-native';
import {
  Briefcase,
  GraduationCap,
  Globe,
  Award,
  Users,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  MapPin,
  Calendar,
  TrendingUp,
} from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData } from '@/lib/useStudentData';
import { useAsyncData } from '@/lib/useAsyncData';
import { SectionHeader, Badge, ErrorState } from '@/components/ui';
import { getStageLabel } from '@/lib/scoring';
import type { Eligibility, EligibilityCheck, OpportunityMatch } from '@/lib/types';

const OPPORTUNITY_ICONS: Record<string, React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>> = {
  Scholarship: GraduationCap,
  'Full Scholarship': GraduationCap,
  'Partial Scholarship': GraduationCap,
  Grant: Award,
  Internship: Briefcase,
  Fellowship: Award,
  'Research Grant': TrendingUp,
  'Cultural Program': Globe,
  'Financial Award': Award,
};

const ELIGIBILITY_BADGE: Record<Eligibility, { label: string; bg: string; color: string }> = {
  eligible: { label: 'ELIGIBLE', bg: Colors.success[100], color: Colors.success[700] },
  may_be_eligible: { label: 'MAY BE ELIGIBLE', bg: Colors.primary[50], color: Colors.primary[700] },
  not_eligible: { label: 'NOT ELIGIBLE', bg: Colors.neutral[100], color: Colors.neutral[600] },
};

const CHECK_SYMBOL: Record<EligibilityCheck['status'], string> = { met: '✓', not_met: '✕', unknown: '?' };

/** Human-readable explanation of one server-computed eligibility check. */
function checkText(c: EligibilityCheck): string {
  switch (c.criterion) {
    case 'stage':
      return `Education stage: ${getStageLabel(String(c.required ?? ''))}`;
    case 'country':
      return c.status === 'unknown'
        ? `Country: ${c.required} (set your country in your profile)`
        : `Country: ${c.required}`;
    case 'scholar_score':
      return `Scholar Score ${Number(c.actual ?? 0).toFixed(1)} / ${c.required} required`;
    case 'mastery':
      return `Average mastery ${Math.round(Number(c.actual ?? 0))}% / ${c.required}% required`;
    case 'subjects':
      return c.status === 'met'
        ? `Subjects: ${c.required}`
        : `Subjects: ${c.required} (no sessions recorded in these subjects yet)`;
    case 'qualification':
      return c.status === 'unknown'
        ? `Qualification in ${c.required} (not decided yet)`
        : `Qualification in ${c.required}`;
    default:
      return String(c.criterion);
  }
}

const providerLabel = (opp: OpportunityMatch) => {
  if (opp.is_scholar_funded) return 'SCHOLAR-FUNDED';
  if (opp.provider_type === 'external') return 'EXTERNAL';
  return 'PARTNER';
};

export default function OpportunitiesScreen() {
  const data = useStudentData();
  const [selected, setSelected] = useState<OpportunityMatch | null>(null);
  // Eligibility is computed by the server from the student's real record.
  const query = useAsyncData(data.getMyOpportunities);
  const opportunities = query.data ?? [];
  const counts = {
    eligible: opportunities.filter((o) => o.eligibility === 'eligible').length,
    may: opportunities.filter((o) => o.eligibility === 'may_be_eligible').length,
  };

  if (query.loading) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>Loading opportunities...</Text>
      </View>
    );
  }

  if (!query.data) {
    return (
      <View style={styles.loadingContainer}>
        <ErrorState message={query.error?.message ?? 'Could not load opportunities'} onRetry={query.reload} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={query.refreshing} onRefresh={query.refresh} />}
    >
      {query.error ? <ErrorState compact message={query.error.message} onRetry={query.reload} /> : null}
      <Text style={styles.pageTitle}>Opportunity Hub</Text>
      <Text style={styles.pageSubtitle}>
        Your academic record connects you to real educational opportunities
      </Text>

      <View style={styles.funnelCard}>
        <Text style={styles.funnelTitle}>The Qualification Pathway</Text>
        <View style={styles.funnelSteps}>
          <View style={styles.funnelStepRow}>
            <View style={styles.funnelStepDot} />
            <Text style={styles.funnelStepText}>All Students</Text>
          </View>
          <View style={styles.funnelLine} />
          <View style={styles.funnelStepRow}>
            <View style={[styles.funnelStepDot, { backgroundColor: Colors.accent[400] }]} />
            <Text style={styles.funnelStepText}>Season Qualifiers (Top-N set by each season)</Text>
          </View>
          <View style={styles.funnelLine} />
          <View style={styles.funnelStepRow}>
            <View style={[styles.funnelStepDot, { backgroundColor: Colors.warning[400] }]} />
            <Text style={styles.funnelStepText}>Advanced Qualification</Text>
          </View>
          <View style={styles.funnelLine} />
          <View style={styles.funnelStepRow}>
            <View style={[styles.funnelStepDot, { backgroundColor: Colors.success[400] }]} />
            <Text style={styles.funnelStepText}>Final Candidates</Text>
          </View>
          <View style={styles.funnelLine} />
          <View style={styles.funnelStepRow}>
            <View style={[styles.funnelStepDot, { backgroundColor: Colors.primary[600] }]} />
            <Text style={styles.funnelStepText}>Partner Opportunities</Text>
          </View>
        </View>
      </View>

      <View style={styles.eligibilityNote}>
        <Text style={styles.eligibilityNoteText}>
          Opportunities are provided by partner organizations. SCHOLAR connects qualified
          students — SCHOLAR does not guarantee funding or admission.
        </Text>
      </View>

      <SectionHeader
        title="Available Opportunities"
        subtitle={`${opportunities.length} open · ${counts.eligible} eligible · ${counts.may} may be eligible`}
      />

      <View style={styles.opportunityList}>
        {opportunities.map((opp) => {
          const Icon = OPPORTUNITY_ICONS[opp.opportunity_type] || Briefcase;
          const badge = ELIGIBILITY_BADGE[opp.eligibility];
          const blockers = opp.checks.filter((c) => c.status !== 'met');

          return (
            <TouchableOpacity
              key={opp.id}
              style={styles.opportunityCard}
              onPress={() => setSelected(opp)}
              activeOpacity={0.7}
            >
              <View style={styles.opportunityTop}>
                <View
                  style={[
                    styles.opportunityIcon,
                    { backgroundColor: opp.logo_color + '20' },
                  ]}
                >
                  <Icon size={22} color={opp.logo_color} strokeWidth={2} />
                </View>
                <View style={styles.opportunityHeaderInfo}>
                  <View style={styles.opportunityBadges}>
                    {!!opp.is_demo && (
                      <Badge label="DEMO" backgroundColor={Colors.warning[100]} color={Colors.warning[700]} />
                    )}
                    <Badge
                      label={providerLabel(opp)}
                      backgroundColor={opp.is_scholar_funded ? Colors.accent[100] : Colors.neutral[100]}
                      color={opp.is_scholar_funded ? Colors.accent[700] : Colors.neutral[600]}
                    />
                  </View>
                  <Text style={styles.opportunityType}>{opp.opportunity_type}</Text>
                </View>
                <View testID={`eligibility-${opp.title}`}>
                  <Badge label={badge.label} backgroundColor={badge.bg} color={badge.color} />
                </View>
              </View>

              <Text style={styles.opportunityTitle}>{opp.title}</Text>
              <Text style={styles.opportunityProvider}>{opp.provider}</Text>

              <View style={styles.opportunityMeta}>
                <View style={styles.metaChip}>
                  <GraduationCap size={12} color={Colors.neutral[500]} strokeWidth={2} />
                  <Text style={styles.metaChipText}>
                    {opp.educational_stage ? getStageLabel(opp.educational_stage) : 'All stages'}
                  </Text>
                </View>
                {opp.available_awards > 0 && (
                  <View style={styles.metaChip}>
                    <Users size={12} color={Colors.neutral[500]} strokeWidth={2} />
                    <Text style={styles.metaChipText}>{opp.available_awards} awards</Text>
                  </View>
                )}
              </View>

              {opp.deadline ? (
                <View style={styles.deadlineRow}>
                  <Calendar size={12} color={Colors.neutral[500]} strokeWidth={2} />
                  <Text style={styles.metaChipText}>
                    Deadline {new Date(opp.deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </Text>
                </View>
              ) : null}

              {opp.eligibility === 'eligible' ? (
                <View style={styles.eligibleBadge}>
                  <CheckCircle2 size={14} color={Colors.success[600]} strokeWidth={2} />
                  <Text style={styles.eligibleText}>
                    {opp.checks.length > 0
                      ? `Eligible because: ${opp.checks.map((c) => `✓ ${c.criterion.replace('_', ' ')}`).join('  ')}`
                      : 'Open to all students'}
                  </Text>
                </View>
              ) : (
                <View style={styles.eligibilityProgress}>
                  {blockers.slice(0, 2).map((c) => (
                    <Text key={c.criterion} style={styles.reasonText}>
                      {CHECK_SYMBOL[c.status]} {checkText(c)}
                    </Text>
                  ))}
                </View>
              )}
              {opp.selection_status ? (
                <Badge
                  label={opp.selection_status === 'awarded' ? 'AWARDED' : opp.selection_status === 'selected' ? 'SELECTED' : 'NOT SELECTED'}
                  backgroundColor={Colors.accent[100]}
                  color={Colors.accent[700]}
                />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.educationFundCard}>
        <View style={styles.educationFundHeader}>
          <Award size={24} color={Colors.accent[500]} strokeWidth={2} />
          <View style={styles.educationFundInfo}>
            <Text style={styles.educationFundTitle}>SCHOLAR Education Fund</Text>
            <Badge label="COMING / FUTURE PROGRAM" size="sm" backgroundColor={Colors.neutral[100]} color={Colors.neutral[500]} />
          </View>
        </View>
        <Text style={styles.educationFundText}>
          Additional educational support for students who demonstrate strong potential
          and/or financial need but do not receive partner opportunities. This is a
          future roadmap program.
        </Text>
      </View>

      <View style={styles.trustNote}>
        <Text style={styles.trustNoteText}>
          Demo opportunities are clearly labeled. SCHOLAR does not guarantee admission,
          funding, or selection by partner organizations.
        </Text>
      </View>

      <View style={styles.bottomSpacer} />

      <Modal
        visible={!!selected}
        transparent
        animationType="slide"
        onRequestClose={() => setSelected(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            {selected && (
              <>
                <ScrollView showsVerticalScrollIndicator={false} style={styles.modalScroll}>
                  <View style={styles.modalTop}>
                    <View
                      style={[
                        styles.modalIcon,
                        { backgroundColor: selected.logo_color + '20' },
                      ]}
                    >
                      {(() => {
                        const Icon = OPPORTUNITY_ICONS[selected.opportunity_type] || Briefcase;
                        return <Icon size={28} color={selected.logo_color} strokeWidth={2} />;
                      })()}
                    </View>
                    <View style={styles.modalBadges}>
                      {!!selected.is_demo && (
                        <Badge label="DEMO" backgroundColor={Colors.warning[100]} color={Colors.warning[700]} />
                      )}
                      <Badge
                        label={providerLabel(selected)}
                        backgroundColor={Colors.neutral[100]}
                        color={Colors.neutral[600]}
                      />
                      <Badge
                        label={ELIGIBILITY_BADGE[selected.eligibility].label}
                        backgroundColor={ELIGIBILITY_BADGE[selected.eligibility].bg}
                        color={ELIGIBILITY_BADGE[selected.eligibility].color}
                      />
                    </View>
                  </View>

                  <Text style={styles.modalTitle}>{selected.title}</Text>
                  <Text style={styles.modalProvider}>{selected.provider}</Text>
                  <Text style={styles.modalType}>{selected.opportunity_type}</Text>

                  {!!selected.description && (
                    <Text style={styles.modalDescription}>{selected.description}</Text>
                  )}

                  <View style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>Eligibility</Text>
                    <View style={styles.eligibilityList}>
                      {selected.checks.length === 0 ? (
                        <Text style={styles.eligibilityItemText}>No requirements — open to all students.</Text>
                      ) : null}
                      {selected.checks.map((c) => (
                        <View key={c.criterion} style={styles.eligibilityItem}>
                          <Text
                            style={[
                              styles.checkSymbol,
                              c.status === 'met' && { color: Colors.success[600] },
                              c.status === 'not_met' && { color: Colors.error[600] },
                            ]}
                          >
                            {CHECK_SYMBOL[c.status]}
                          </Text>
                          <Text style={styles.eligibilityItemText}>{checkText(c)}</Text>
                        </View>
                      ))}
                    </View>
                  </View>

                  <View style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>Details</Text>
                    {!!selected.funding_benefit && (
                      <View style={styles.detailRow}>
                        <Text style={styles.detailLabel}>Benefit</Text>
                        <Text style={styles.detailValue}>{selected.funding_benefit}</Text>
                      </View>
                    )}
                    {selected.available_awards > 0 && (
                      <View style={styles.detailRow}>
                        <Text style={styles.detailLabel}>Awards</Text>
                        <Text style={styles.detailValue}>{selected.available_awards} available</Text>
                      </View>
                    )}
                    {!!selected.deadline && (
                      <View style={styles.detailRow}>
                        <Text style={styles.detailLabel}>Deadline</Text>
                        <Text style={styles.detailValue}>
                          {new Date(selected.deadline).toLocaleDateString('en-US', {
                            year: 'numeric',
                            month: 'long',
                            day: 'numeric',
                          })}
                        </Text>
                      </View>
                    )}
                  </View>

                  {!!selected.application_instructions && (
                    <View style={styles.modalSection}>
                      <Text style={styles.modalSectionTitle}>How to Apply</Text>
                      <Text style={styles.modalInstructions}>
                        {selected.application_instructions}
                      </Text>
                    </View>
                  )}

                  {selected.eligibility === 'eligible' ? (
                    <View style={styles.eligibleBanner}>
                      <CheckCircle2 size={18} color={Colors.success[600]} strokeWidth={2} />
                      <Text style={styles.eligibleBannerText}>You meet the listed requirements</Text>
                    </View>
                  ) : (
                    <View style={styles.notEligibleBanner}>
                      <View style={styles.reasonRow}>
                        {selected.eligibility === 'not_eligible' ? (
                          <XCircle size={16} color={Colors.warning[500]} strokeWidth={2} />
                        ) : (
                          <Clock size={16} color={Colors.primary[500]} strokeWidth={2} />
                        )}
                        <Text style={styles.reasonText}>
                          {selected.eligibility === 'not_eligible'
                            ? 'You do not meet every requirement yet.'
                            : 'Some requirements cannot be confirmed from your record yet.'}
                        </Text>
                      </View>
                      <Text style={styles.encourageText}>
                        Keep studying and proving what you know. Meeting the requirements does not guarantee selection.
                      </Text>
                    </View>
                  )}
                </ScrollView>

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.closeButton}
                    onPress={() => setSelected(null)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.closeButtonText}>CLOSE</Text>
                  </TouchableOpacity>
                  {!!selected.application_url && (
                    <TouchableOpacity
                      style={styles.applyButton}
                      onPress={() => Linking.openURL(selected.application_url!)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.applyButtonText}>APPLY EXTERNALLY</Text>
                      <ExternalLink size={16} color={Colors.neutral[0]} strokeWidth={2.5} />
                    </TouchableOpacity>
                  )}
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  deadlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  checkSymbol: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.primary[500],
    width: 16,
    textAlign: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: Colors.neutral[50],
  },
  content: {
    padding: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 15,
    color: Colors.neutral[400],
  },
  pageTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 26,
    color: Colors.neutral[900],
  },
  pageSubtitle: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    marginTop: 2,
    marginBottom: Spacing.lg,
  },
  funnelCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    marginBottom: Spacing.md,
  },
  funnelTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 15,
    color: Colors.neutral[900],
    marginBottom: Spacing.md,
  },
  funnelSteps: {
    gap: 0,
  },
  funnelStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  funnelStepDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.primary[500],
  },
  funnelStepText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[700],
  },
  funnelLine: {
    width: 1,
    height: 16,
    backgroundColor: Colors.neutral[300],
    marginLeft: 4.5,
  },
  eligibilityNote: {
    backgroundColor: Colors.primary[50],
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.primary[200],
  },
  eligibilityNoteText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.primary[700],
    lineHeight: 18,
  },
  opportunityList: {
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  opportunityCard: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
  },
  opportunityTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 10,
  },
  opportunityIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  opportunityHeaderInfo: {
    flex: 1,
  },
  opportunityBadges: {
    flexDirection: 'row',
    gap: 4,
    marginBottom: 4,
  },
  opportunityType: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 12,
    color: Colors.neutral[500],
  },
  opportunityTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[900],
    lineHeight: 22,
  },
  opportunityProvider: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  opportunityMeta: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    flexWrap: 'wrap',
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.neutral[50],
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  metaChipText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 11,
    color: Colors.neutral[600],
  },
  eligibilityProgress: {
    marginTop: Spacing.md,
    backgroundColor: Colors.neutral[50],
    borderRadius: Radius.md,
    padding: Spacing.sm,
  },
  eligibilityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  eligibilityLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[500],
  },
  eligibilityValue: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 12,
    color: Colors.neutral[700],
  },
  eligibleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: Spacing.md,
  },
  eligibleText: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 12,
    color: Colors.success[600],
  },
  educationFundCard: {
    backgroundColor: Colors.accent[50],
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.accent[200],
    marginBottom: Spacing.md,
  },
  educationFundHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  educationFundInfo: {
    flex: 1,
    gap: 4,
  },
  educationFundTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 16,
    color: Colors.neutral[900],
  },
  educationFundText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[600],
    lineHeight: 18,
  },
  trustNote: {
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  trustNoteText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[500],
    textAlign: 'center',
    lineHeight: 18,
  },
  bottomSpacer: {
    height: Spacing.xxl,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: Colors.neutral[0],
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Spacing.lg,
    maxHeight: '90%',
  },
  modalScroll: {
    maxHeight: 500,
  },
  modalTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.md,
  },
  modalIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBadges: {
    flexDirection: 'row',
    gap: 4,
  },
  modalTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 22,
    color: Colors.neutral[900],
    lineHeight: 28,
  },
  modalProvider: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 14,
    color: Colors.neutral[600],
    marginTop: 4,
  },
  modalType: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 12,
    color: Colors.neutral[500],
    marginTop: 2,
  },
  modalDescription: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[600],
    lineHeight: 20,
    marginTop: Spacing.md,
  },
  modalSection: {
    marginTop: Spacing.lg,
  },
  modalSectionTitle: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[900],
    marginBottom: 8,
  },
  eligibilityList: {
    gap: 8,
  },
  eligibilityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  eligibilityItemText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[700],
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Colors.neutral[100],
  },
  detailLabel: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[500],
  },
  detailValue: {
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.neutral[700],
  },
  modalInstructions: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 13,
    color: Colors.neutral[600],
    lineHeight: 18,
  },
  eligibleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.success[50],
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginTop: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.success[200],
  },
  eligibleBannerText: {
    flex: 1,
    fontFamily: Typography.fontFamilySemiBold,
    fontSize: 13,
    color: Colors.success[700],
  },
  notEligibleBanner: {
    backgroundColor: Colors.warning[50],
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginTop: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.warning[200],
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  reasonText: {
    fontFamily: Typography.fontFamilyMedium,
    fontSize: 13,
    color: Colors.neutral[700],
  },
  encourageText: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[600],
    marginTop: 8,
    lineHeight: 16,
  },
  modalActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  closeButton: {
    flex: 1,
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  closeButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[600],
  },
  applyButton: {
    flex: 1.5,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
  },
  applyButtonText: {
    fontFamily: Typography.fontFamilyBold,
    fontSize: 14,
    color: Colors.neutral[0],
  },
});
