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
import { SectionHeader, Badge, ProgressBar, ErrorState } from '@/components/ui';
import { getStageLabel } from '@/lib/scoring';
import type { Opportunity } from '@/lib/types';

const OPPORTUNITY_ICONS: Record<string, React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>> = {
  'Full Scholarship': GraduationCap,
  'Partial Scholarship': GraduationCap,
  Grant: Award,
  Internship: Briefcase,
  Fellowship: Award,
  'Research Grant': TrendingUp,
  'Cultural Program': Globe,
  'Financial Award': Award,
};

export default function OpportunitiesScreen() {
  const data = useStudentData();
  const [selected, setSelected] = useState<Opportunity | null>(null);
  const query = useAsyncData(async () => {
    const [opportunities, profile] = await Promise.all([data.getOpportunities(), data.getProfile()]);
    return { opportunities, profile };
  });
  const opportunities = query.data?.opportunities ?? [];
  const profile = query.data?.profile ?? null;

  const checkEligibility = (opp: Opportunity) => {
    if (!profile) return { eligible: false, reasons: [] as string[] };
    const reasons: string[] = [];
    if (profile.scholarScore < opp.min_scholar_score) {
      reasons.push(`Scholar Score: ${profile.scholarScore.toFixed(1)} / ${opp.min_scholar_score} required`);
    }
    // min_mastery is a percentage, so compare it with the student's average mastery %.
    if (profile.avgMastery < opp.min_mastery) {
      reasons.push(`Average Mastery: ${Math.round(profile.avgMastery)}% / ${opp.min_mastery}% required`);
    }
    return { eligible: reasons.length === 0, reasons };
  };

  const providerLabel = (type: string) => {
    if (type === 'scholar_funded') return 'SCHOLAR-FUNDED';
    if (type === 'external') return 'EXTERNAL';
    return 'PARTNER';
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
            <Text style={styles.funnelStepText}>Top 5,000 Qualifiers</Text>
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
        subtitle={`${opportunities.length} ${opportunities.length === 1 ? 'program' : 'programs'} listed`}
      />

      <View style={styles.opportunityList}>
        {opportunities.map((opp) => {
          const Icon = OPPORTUNITY_ICONS[opp.opportunity_type] || Briefcase;
          const eligibility = checkEligibility(opp);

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
                      label={providerLabel(opp.provider_type)}
                      backgroundColor={
                        opp.provider_type === 'scholar_funded'
                          ? Colors.accent[100]
                          : Colors.neutral[100]
                      }
                      color={
                        opp.provider_type === 'scholar_funded'
                          ? Colors.accent[700]
                          : Colors.neutral[600]
                      }
                    />
                  </View>
                  <Text style={styles.opportunityType}>{opp.opportunity_type}</Text>
                </View>
                <View>
                  {eligibility.eligible ? (
                    <CheckCircle2 size={20} color={Colors.success[500]} strokeWidth={2} />
                  ) : (
                    <Clock size={20} color={Colors.warning[500]} strokeWidth={2} />
                  )}
                </View>
              </View>

              <Text style={styles.opportunityTitle}>{opp.title}</Text>
              <Text style={styles.opportunityProvider}>{opp.provider}</Text>

              <View style={styles.opportunityMeta}>
                <View style={styles.metaChip}>
                  <GraduationCap size={12} color={Colors.neutral[500]} strokeWidth={2} />
                  <Text style={styles.metaChipText}>
                    {getStageLabel(opp.educational_stage || '')}
                  </Text>
                </View>
                {opp.available_awards > 0 && (
                  <View style={styles.metaChip}>
                    <Users size={12} color={Colors.neutral[500]} strokeWidth={2} />
                    <Text style={styles.metaChipText}>{opp.available_awards} awards</Text>
                  </View>
                )}
              </View>

              {!eligibility.eligible && !!profile && (
                <View style={styles.eligibilityProgress}>
                  <View style={styles.eligibilityRow}>
                    <Text style={styles.eligibilityLabel}>Your Score</Text>
                    <Text style={styles.eligibilityValue}>
                      {profile.scholarScore.toFixed(1)}
                    </Text>
                  </View>
                  <View style={styles.eligibilityRow}>
                    <Text style={styles.eligibilityLabel}>Required</Text>
                    <Text style={styles.eligibilityValue}>
                      {opp.min_scholar_score}
                    </Text>
                  </View>
                  <ProgressBar
                    value={profile.scholarScore}
                    max={opp.min_scholar_score}
                    color={eligibility.eligible ? Colors.success[500] : Colors.warning[500]}
                    height={5}
                    showValue
                    label="Progress"
                  />
                </View>
              )}

              {eligibility.eligible && (
                <View style={styles.eligibleBadge}>
                  <CheckCircle2 size={14} color={Colors.success[600]} strokeWidth={2} />
                  <Text style={styles.eligibleText}>You meet the requirements</Text>
                </View>
              )}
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
                        label={providerLabel(selected.provider_type)}
                        backgroundColor={Colors.neutral[100]}
                        color={Colors.neutral[600]}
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
                      <View style={styles.eligibilityItem}>
                        <GraduationCap size={16} color={Colors.neutral[500]} strokeWidth={2} />
                        <Text style={styles.eligibilityItemText}>
                          {getStageLabel(selected.educational_stage || '')}
                        </Text>
                      </View>
                      <View style={styles.eligibilityItem}>
                        <TrendingUp size={16} color={Colors.neutral[500]} strokeWidth={2} />
                        <Text style={styles.eligibilityItemText}>
                          Scholar Score ≥ {selected.min_scholar_score}
                        </Text>
                      </View>
                      <View style={styles.eligibilityItem}>
                        <Award size={16} color={Colors.neutral[500]} strokeWidth={2} />
                        <Text style={styles.eligibilityItemText}>
                          Mastery ≥ {selected.min_mastery}%
                        </Text>
                      </View>
                      {!!selected.subjects && selected.subjects.length > 0 && (
                        <View style={styles.eligibilityItem}>
                          <Briefcase size={16} color={Colors.neutral[500]} strokeWidth={2} />
                          <Text style={styles.eligibilityItemText}>
                            Subjects: {selected.subjects.join(', ')}
                          </Text>
                        </View>
                      )}
                      {!!selected.countries && selected.countries.length > 0 && !selected.countries.includes('Global') && (
                        <View style={styles.eligibilityItem}>
                          <MapPin size={16} color={Colors.neutral[500]} strokeWidth={2} />
                          <Text style={styles.eligibilityItemText}>
                            {selected.countries.join(', ')}
                          </Text>
                        </View>
                      )}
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

                  {(() => {
                    const eligibility = checkEligibility(selected);
                    if (eligibility.eligible) {
                      return (
                        <View style={styles.eligibleBanner}>
                          <CheckCircle2 size={18} color={Colors.success[600]} strokeWidth={2} />
                          <Text style={styles.eligibleBannerText}>
                            You meet the eligibility requirements
                          </Text>
                        </View>
                      );
                    }
                    return (
                      <View style={styles.notEligibleBanner}>
                        {eligibility.reasons.map((r, i) => (
                          <View key={i} style={styles.reasonRow}>
                            <XCircle size={16} color={Colors.warning[500]} strokeWidth={2} />
                            <Text style={styles.reasonText}>{r}</Text>
                          </View>
                        ))}
                        <Text style={styles.encourageText}>
                          Keep studying and proving what you know to reach this opportunity.
                        </Text>
                      </View>
                    );
                  })()}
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
