// Sources cited by the guidance (wizard, chips, banners, explainers).
// Every URL was loaded and read on 2026-10-04; the comment after each
// entry is the rule it supports. GraphPad pages are cited nominatively, as
// the reference documentation users compare results against.

export interface Source { label: string; url: string }

const S = "https://www.graphpad.com/guides/prism/latest/statistics/";
const C = "https://www.graphpad.com/guides/prism/latest/curve-fitting/";

export const SRC = {
  // Data type x goal table (Motulsky, Intuitive Biostatistics ch. 37).
  gpChooseTest: { label: "GraphPad FAQ 1790: Choosing a statistical test",
    url: "https://www.graphpad.com/support/faqid/1790/" },
  // Paired vs unpaired by design; Welch as a default; ratio paired when
  // the ratio is consistent.
  gpChooseT: { label: "GraphPad Statistics Guide: Experimental design tab, t tests",
    url: `${S}stat_choosing_a_t_test.htm` },
  // "The Welch test is recommended to be the default test unless there is a
  // compelling reason to use an equal variance test."
  gpWelch: { label: "GraphPad Statistics Guide: The unequal variance (Welch) t test",
    url: `${S}stat_the_unequal_variance_welch_t_t.htm` },
  // Decide equal variances from the design, not by testing the data.
  gpWelchQa: { label: "GraphPad Statistics Guide: Q&A, choosing a test to compare two groups",
    url: `${S}stat_qa_choosing_a_test_to_compare_.htm` },
  gpPairedT: { label: "GraphPad Statistics Guide: Paired or ratio paired t test",
    url: `${S}stat_paired_or_ratio_t_test.htm` },
  gpRatioPaired: { label: "GraphPad FAQ 1574: The ratio paired t test",
    url: "https://www.graphpad.com/support/faq/the-ratio-paired-t-test/" },
  gpOneSample: { label: "GraphPad Statistics Guide: One-sample t and Wilcoxon signed rank test",
    url: `${S}stat_how_to_one-sample_t_test_and_w.htm` },
  // One-sample t test of log(ratios) against 0 (ratio 1).
  gpRatioT: { label: "GraphPad FAQ 1721: Analyzing ratios with logs",
    url: "https://www.graphpad.com/support/faqid/1721/" },
  // A control column of identical values is not data: delete it and run a
  // one-sample t test against that value.
  gpNormalizeFaq: { label: "GraphPad FAQ 1631: The unpaired t test when all values in one group are identical",
    url: "https://www.graphpad.com/support/faq/the-unpaired-t-test-when-all-values-in-one-group-are-identical/" },
  // Don't automate the switch to nonparametric from a normality test.
  gpNormalityChoice: { label: "GraphPad Statistics Guide: Don't automate the decision to use a nonparametric test",
    url: `${S}using_a_normality_test_to_choo.htm` },
  // Small samples (< ~12): normality tests not very useful, rank tests
  // have too little power; large samples: parametric tests are robust.
  gpNonparametric: { label: "GraphPad Statistics Guide: Nonparametric tests with small and large samples",
    url: `${S}choosing_parametric_vs__nonpar.htm` },
  gpNormalityQa: { label: "GraphPad Statistics Guide: Q&A, normality tests",
    url: `${S}stat_qa_normality_tests.htm` },
  // Welch / Brown-Forsythe ANOVA when SDs are not assumed equal; do not
  // assume sphericity if unsure.
  gpChooseAnova: { label: "GraphPad Statistics Guide: Experimental design tab, one-way ANOVA",
    url: `${S}stat_choosing_test_one-way_anova.htm` },
  gpWelchAnova: { label: "GraphPad Statistics Guide: Interpreting Welch and Brown-Forsythe tests",
    url: `${S}interpreting_welch_browne-forsythe_tests.htm` },
  // Tukey for all pairs, Dunnett vs control, Šídák for selected pairs;
  // Games-Howell (large n) or Dunnett T3 (n < 50) with unequal SDs.
  gpMultipleComparisons: { label: "GraphPad Statistics Guide: Options tab, multiple comparisons (one-way ANOVA)",
    url: `${S}stat_options_tab_1wayanova.htm` },
  gpMcSummary: { label: "GraphPad Statistics Guide: Summary of multiple comparisons tests",
    url: `${S}stat_summary_of_multiple_comparison.htm` },
  gpMcHowTo: { label: "GraphPad Statistics Guide: How to choose multiple comparisons after ANOVA",
    url: `${S}stat_how_to_multiple_comparisons_af.htm` },
  gpTwoWay: { label: "GraphPad Statistics Guide: Multiple comparisons tab, two-way ANOVA",
    url: `${S}stat_multiple_comparisons_tab_2way.htm` },
  gpTwoWayMc: { label: "GraphPad Statistics Guide: Q&A, multiple comparisons after ANOVA",
    url: `${S}stat_qa_multiple_comparisons_after_.htm` },
  gpThreeWay: { label: "GraphPad Statistics Guide: What is three-way ANOVA used for?",
    url: `${S}stat_what_is_three-way_anova_used_f.htm` },
  gpSphericity: { label: "GraphPad Statistics Guide: Sphericity and compound symmetry",
    url: `${S}stat_sphericity_and_compound_symmet.htm` },
  gpEpsilon: { label: "GraphPad Statistics Guide: Geisser-Greenhouse epsilon",
    url: `${S}stat_epsilon.htm` },
  // RM ANOVA cannot use subjects with a missing value; mixed model can.
  gpMixed: { label: "GraphPad Statistics Guide: Missing values in repeated measures",
    url: `${S}stat_missing-values-in-repeated-mea.htm` },
  gpRmAnova: { label: "GraphPad Statistics Guide: Repeated measures tab, one-way ANOVA",
    url: `${S}stat_repeated-measures-tab1way.htm` },
  // Technical replicates are pseudoreplicates: nested t / nested ANOVA.
  gpNested: { label: "GraphPad Statistics Guide: Overview of nested t tests and ANOVA",
    url: `${S}stat_overview-of-nested-t-tests.htm` },
  gpContingency: { label: "GraphPad Statistics Guide: Options for contingency table analyses",
    url: `${S}stat_chi-square_or_fishers_test.htm` },
  // "If in doubt, report the logrank test."
  gpLogrankGehan: { label: "GraphPad Statistics Guide: Analysis choices for survival analysis",
    url: `${S}stat_analysis_choices_for_survival.htm` },
  gpHazardRatio: { label: "GraphPad Statistics Guide: The hazard ratio",
    url: `${S}stat_the_hazard_ratio.htm` },
  gpSurvival: { label: "GraphPad Statistics Guide: Survival analysis checklist",
    url: `${S}stat_checklist_survival_analyses.htm` },
  gpMedianSurvival: { label: "GraphPad Statistics Guide: Median survival",
    url: `${S}stat_interpreting_results_ratio_of_.htm` },
  gpTails: { label: "GraphPad Statistics Guide: One-tail vs. two-tail P values",
    url: `${S}one-tail_vs__two-tail_p_values.htm` },
  gpTwoTailed: { label: "GraphPad Statistics Guide: Advice, use two-tailed P values",
    url: `${S}stat_advice_use_two-tailed_p_values.htm` },
  gpSdSem: { label: "GraphPad Statistics Guide: When to plot SD vs. SEM",
    url: `${S}statwhentoplotsdvssem.htm` },
  gpChecklists: { label: "GraphPad Statistics Guide: Analysis checklists",
    url: `${S}analysis_checklists2.htm` },
  gpAdjustedP: { label: "GraphPad Statistics Guide: Multiplicity adjusted P values",
    url: `${S}stat_multiplicity_adjusted_p_values.htm` },
  gpExactP: { label: "GraphPad Statistics Guide: Exact (uncorrected) P values from multiple comparisons",
    url: `${S}stat_exact_p_values_from_multiple_c.htm` },
  // Percentile rank P(n+1)/100 = Hyndman & Fan definition 6.
  gpPercentiles: { label: "GraphPad Statistics Guide: Percentiles and the median",
    url: `${S}stat_percentiles_and_the_median.htm` },

  gpAmbiguous: { label: "GraphPad Curve Fitting Guide: Ambiguous fits",
    url: `${C}reg_analysischeck_nonlin_ambiguous.htm` },
  gpHitConstraint: { label: "GraphPad Curve Fitting Guide: Hit constraint",
    url: `${C}reg_analysischeck_hitconstraint.htm` },
  gpNotConverged: { label: "GraphPad Curve Fitting Guide: Not converged",
    url: `${C}reg_analysischeck_nonlin_not_converged.htm` },
  gpRelAbsIc50: { label: "GraphPad Curve Fitting Guide: 50% of what? Relative vs. absolute IC50",
    url: `${C}reg_50_of_what__relative_vs_absolu.htm` },
  gpR2: { label: "GraphPad Curve Fitting Guide: R squared",
    url: `${C}reg_intepretingnonlinr2.htm` },
  gpLogEc50Ci: { label: "GraphPad Curve Fitting Guide: Why fit the logEC50 rather than the EC50",
    url: `${C}reg_why_prism_fits_the_logec50_rat.htm` },
  gpNormalizing: { label: "GraphPad Curve Fitting Guide: Pros and cons of normalizing",
    url: `${C}reg_pros_and_cons_of_normalizing.htm` },
  gpWideCi: { label: "GraphPad Curve Fitting Guide: Standard errors and confidence intervals",
    url: `${C}reg_standard_errors_and_confidence.htm` },
  gpInterpolate: { label: "GraphPad Curve Fitting Guide: Interpolating from a standard curve",
    url: `${C}reg_interpolating_from_a_standard_.htm` },
  gpCompareCurves: { label: "GraphPad Curve Fitting Guide: Interpreting the extra sum-of-squares F test",
    url: `${C}reg_interpreting_comparison_of_mod_2.htm` },
  gpGlobalFit: { label: "GraphPad Curve Fitting Guide: Global nonlinear regression example",
    url: `${C}reg_example_global_nonlin.htm` },

  // Data are independent when a random factor affects only one value; an
  // experiment done once in triplicate is one value, not three (small-n
  // results, "What does each value represent?"). Read 2026-10-09.
  gpIndependent: { label: "GraphPad Statistics Guide: The need for independent samples",
    url: `${S}the_need_for_independent_samples.htm` },
  // Three comparisons at 0.05 each: 14% chance of at least one false
  // positive; 13 comparisons: about 50%. Read 2026-10-09.
  gpMultipleProblem: { label: "GraphPad Statistics Guide: The multiple comparisons problem",
    url: `${S}beware_of_multiple_comparisons.htm` },
  // Matching removes subject-to-subject (block) variability; the F test
  // for matching says whether it helped. Read 2026-10-09.
  gpRmChecklist: { label: "GraphPad Statistics Guide: Repeated measures one-way ANOVA (analysis checklist)",
    url: `${S}stat_checklist_1wayanova_rm.htm` },
  // Not observed power: the power to detect an effect worth detecting,
  // or the confidence interval. Read 2026-10-09.
  gpPostHocPower: { label: "GraphPad FAQ 1710: Why post-hoc power analysis is futile",
    url: "https://www.graphpad.com/support/faq/why-it-is-not-helpful-to-compute-the-power-of-an-experiment-to-detect-the-difference-actually-observed-why-is-post-hoc-power-analysis-futile/" },
  // Randomised block designs (day, batch, litter as the block) remove
  // between-block variation and raise power.
  festing2014: { label: "Festing 2014, Randomized block experimental designs can increase the power and reproducibility of laboratory animal experiments, ILAR J 55:472",
    url: "https://doi.org/10.1093/ilar/ilu045" },
  // P-125, checked on Crossref 2026-12-13. Row, column and edge
  // (positional) effects on plates: controls and samples should not be
  // confined to plate regions.
  malo2006: { label: "Malo et al. 2006, Statistical practice in high-throughput screening data analysis, Nat Biotechnol 24:167",
    url: "https://doi.org/10.1038/nbt1186" },
  // Evaporation and temperature gradients make outer wells read differently.
  lundholt2003: { label: "Lundholt et al. 2003, A simple technique for reducing edge effect in cell-based assays, J Biomol Screen 8:566",
    url: "https://doi.org/10.1177/1087057103256465" },
  // Restricted randomisation: redraw layouts that put a treatment in a
  // systematic pattern.
  bailey1987: { label: "Bailey 1987, Restricted randomization: a practical example, J Am Stat Assoc 82:712",
    url: "https://doi.org/10.1080/01621459.1987.10478487" },
  // A biological group processed entirely in one batch (day, plate, run)
  // is confounded with it: the batch effect cannot be separated from the
  // group effect, and no analysis repairs it.
  leek2010: { label: "Leek et al. 2010, Tackling the widespread and critical impact of batch effects in high-throughput data, Nat Rev Genet 11:733",
    url: "https://doi.org/10.1038/nrg2825" },
  // Pseudoreplication: wells, cells or repeated reads counted as n.
  lazic2010: { label: "Lazic 2010, The problem of pseudoreplication in neuroscientific studies, BMC Neurosci 11:5",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2817684/" },
  // Potencies are averaged and compared as logs (logEC50 / pEC50), whose
  // distribution is close to Gaussian; the EC50 itself is not. Checked on
  // PubMed (PMID 9786022) 2026-11-23.
  christopoulos1998: { label: "Christopoulos 1998, Assessing the distribution of parameters in models of ligand-receptor interaction: to log or not to log, Trends Pharmacol Sci 19:351",
    url: "https://pubmed.ncbi.nlm.nih.gov/9786022/" },
  // The Schild plot: log(DR − 1) against log[antagonist], slope 1 for
  // simple competitive antagonism, pA2 at its X intercept (P-49). Loaded
  // 2026-11-23 (PMC record; the full text is page images).
  arunlakshana1959: { label: "Arunlakshana & Schild 1959, Some quantitative uses of drug antagonists, Br J Pharmacol Chemother 14:48",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC1481829/" },
  // Inverse prediction (calibration): the inversion interval of an
  // unknown read off a fitted curve, with the scatter of its own reading
  // (P-22). Loaded 2026-11-24 (the article page, Sections 2.1 and 3.1).
  greenwell2014: { label: "Greenwell & Schubert Kabban 2014, investr: an R package for inverse estimation, R Journal 6(1):90",
    url: "https://journal.r-project.org/articles/RJ-2014-009/" },
  // Holm's step-down procedure (Holm-Šídák: its Šídák form).
  holm1979: { label: "Holm 1979, A simple sequentially rejective multiple test procedure, Scand J Stat 6:65",
    url: "https://www.jstor.org/stable/4615733" },

  // n = biological replicates; P "using an n of three, not 300".
  // Spreadsheets with default settings turn gene names into dates and
  // numbers (about a fifth of papers with Excel gene lists affected).
  ziemann2016: { label: "Ziemann et al. 2016, Gene name errors are widespread in the scientific literature, Genome Biol 17:177",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4994289/" },
  lord2020: { label: "Lord et al. 2020, SuperPlots, J Cell Biol 219:e202001064",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7265319/" },
  // Show the data; bar graphs of small samples hide the distribution.
  weissgerber2015: { label: "Weissgerber et al. 2015, Beyond bar and line graphs, PLoS Biol 13:e1002128",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4406565/" },
  // n as a discrete number with its unit; one- or two-sided; level of
  // tests in hierarchical designs.
  natureSummary: { label: "Nature Portfolio Reporting Summary",
    url: "https://www.nature.com/documents/nr-reporting-summary-flat.pdf" },
  // mean (SD), not SEM for variability; exact P; state tails.
  sampl: { label: "Lang & Altman, SAMPL guidelines (EQUATOR Network)",
    url: "https://www.equator-network.org/reporting-guidelines/sampl/" },

  // Wave 2 (needs preregistration-plan, design-stage-checks,
  // interaction-question). Every URL loaded and read on 2026-10-09.
  // The interaction asks whether the effect of one factor is the same at
  // every level of the other; often the most important of the three tests.
  gpTwoWayResults: { label: "GraphPad Statistics Guide: Interpreting results: Two-way ANOVA",
    url: `${S}how_to_think_about_results_from_two-way_anova.htm` },
  // "Significant" vs "not significant" is not itself a significant
  // difference: test the difference of the effects.
  gelmanStern2006: { label: "Gelman & Stern 2006, The difference between “significant” and “not significant” is not itself statistically significant, Am Stat 60:328",
    url: "https://doi.org/10.1198/000313006X152649" },
  // 79 of 157 neuroscience papers compared two separate tests instead of
  // testing the interaction.
  nieuwenhuis2011: { label: "Nieuwenhuis, Forstmann & Wagenmakers 2011, Erroneous analyses of interactions in neuroscience: a problem of significance, Nat Neurosci 14:1105",
    url: "https://doi.org/10.1038/nn.2886" },
  // Pairwise log-rank tests with a multiplicity correction; the log-rank
  // test for trend for ordered groups.
  gpSurvivalPairwise: { label: "GraphPad Statistics Guide: Interpreting results: Multiple comparisons of survival curves",
    url: `${S}stat_multiple_comparisons_of_surviv.htm` },
  gpLogrankTrend: { label: "GraphPad Statistics Guide: The logrank test for trend",
    url: `${S}stat_the_logrank_test_for_trend_.htm` },
  // Results are only interpretable at face value when every analysis
  // choice was made as planned; one-tailed P only with a recorded
  // prediction; say whether n was chosen in advance.
  gpDontPHack: { label: "GraphPad Statistics Guide: Advice: Don't P-Hack",
    url: `${S}stat_advice_dont_p-hack.htm` },
  motulsky2014: { label: "Motulsky 2014, Common misconceptions about data analysis and statistics, Naunyn-Schmiedeberg's Arch Pharmacol 387:1017",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4203998/" },
  // ARRIVE 2.0: 1 study design (control groups, experimental unit),
  // 4 randomisation, 5 blinding, 19 protocol registration.
  arrive2020: { label: "Percie du Sert et al. 2020, The ARRIVE guidelines 2.0, PLoS Biol 18:e3000410",
    url: "https://doi.org/10.1371/journal.pbio.3000410" },
  arriveRandomisation: { label: "ARRIVE 2.0 item 4: Randomisation",
    url: "https://arriveguidelines.org/arrive-guidelines/randomisation" },
  arriveBlinding: { label: "ARRIVE 2.0 item 5: Blinding/masking",
    url: "https://arriveguidelines.org/arrive-guidelines/blinding" },
  arriveProtocol: { label: "ARRIVE 2.0 item 19: Protocol registration",
    url: "https://arriveguidelines.org/arrive-guidelines/protocol-registration" },
  arriveDesign: { label: "ARRIVE 2.0 item 1: Study design",
    url: "https://arriveguidelines.org/arrive-guidelines/study-design" },
  // Item 3a: criteria for including and excluding animals and data
  // points, and whether they were set a priori (read 2026-11-23).
  arriveCriteria: { label: "ARRIVE 2.0 item 3: Inclusion and exclusion criteria",
    url: "https://arriveguidelines.org/arrive-guidelines/inclusion-and-exclusion-criteria" },
  // Item 8a: species, strain and substrain, sex, age or developmental
  // stage; a reason when sex is not reported (read 2026-11-23).
  arriveAnimals: { label: "ARRIVE 2.0 item 8: Experimental animals",
    url: "https://arriveguidelines.org/arrive-guidelines/experimental-animals" },
  // SAGER: report the sex of subjects and analyse results by sex, or say
  // why not. NIH SABV: consider sex as a biological variable in cell and
  // animal studies. (DOIs resolve to the articles; 2026-11-23.)
  heidari2016: { label: "Heidari et al. 2016, Sex and Gender Equity in Research: the SAGER guidelines, Res Integr Peer Rev 1:2",
    url: "https://doi.org/10.1186/s41073-016-0007-6" },
  claytonCollins2014: { label: "Clayton & Collins 2014, NIH to balance sex in cell and animal studies, Nature 509:282",
    url: "https://doi.org/10.1038/509282a" },
  // Technical repeats / nested observations treated as independent
  // inflate false positives; use the unit or a multilevel model.
  aarts2014: { label: "Aarts et al. 2014, A solution to dependency: using multilevel analysis to accommodate nested data, Nat Neurosci 17:491",
    url: "https://doi.org/10.1038/nn.3648" },
  // Planning a dose series (P-97): at least two concentrations beyond each
  // bend point for a relative IC50; the bend points of the 4PL.
  sebaugh2011: { label: "Sebaugh 2011, Guidelines for accurate EC50/IC50 estimation, Pharm Stat 10:128",
    url: "https://doi.org/10.1002/pst.426" },
  sebaughMcCray2003: { label: "Sebaugh and McCray 2003, Defining the linear portion of a sigmoid-shaped curve: bend points, Pharm Stat 2:167",
    url: "https://doi.org/10.1002/pst.62" },

  // Graphs (P-25, P-26); each read on 2026-11-23.
  // "Bar charts should generally include a zero baseline (or equivalent)
  // given that bars encode their variables as lengths" (ch. 1, Problems
  // of honesty and good judgment; online second-edition draft).
  healyZeroBaseline: { label: "Healy, Data Visualization: A Practical Introduction, ch. 1, Problems of honesty and good judgment",
    url: "https://socviz.co/01-look-at-data.html" },
  // The geometric mean and the multiplicative standard deviation s*,
  // written x̄* ×/ s* ("times-divide"), back-transformed from the logs.
  limpertStahel2011: { label: "Limpert & Stahel 2011, Problems with using the normal distribution – and ways to improve quality and efficiency of data analysis, PLoS ONE 6:e21403",
    url: "https://doi.org/10.1371/journal.pone.0021403" },
  // "The Mann-Whitney test is a test of both location and shape": it
  // compares whole distributions (ranks), not medians.
  hart2001: { label: "Hart 2001, Mann-Whitney test is not just a test of medians: differences in spread can be important, BMJ 323:391",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC1120984/" },

  // RM ANOVA reporting (P-40). Mauchly's test of sphericity; the
  // Huynh-Feldt epsilon with Lecoutre's correction for designs with
  // groups (R car and afex); partial omega squared for designs with
  // subjects (as R effectsize computes it).
  mauchly1940: { label: "Mauchly 1940, Significance test for sphericity of a normal n-variate distribution, Ann Math Stat 11:204",
    url: "https://doi.org/10.1214/aoms/1177731915" },
  lecoutre1991: { label: "Lecoutre 1991, A correction for the ε̃ approximate test in repeated measures designs with two or more independent groups, J Educ Stat 16:371",
    url: "https://doi.org/10.3102/10769986016004371" },
  olejnikAlgina2003: { label: "Olejnik & Algina 2003, Generalized eta and omega squared statistics, Psychol Methods 8:434",
    url: "https://doi.org/10.1037/1082-989X.8.4.434" },
  // Repeated-measures correlation (P-27): several pairs per subject are
  // not independent; rm-corr gives the within-subject association.
  bakdashMarusich2017: { label: "Bakdash & Marusich 2017, Repeated measures correlation, Front Psychol 8:456",
    url: "https://doi.org/10.3389/fpsyg.2017.00456" },
  blandAltman1995: { label: "Bland & Altman 1995, Calculating correlation coefficients with repeated observations: Part 1, correlation within subjects, BMJ 310:446",
    url: "https://doi.org/10.1136/bmj.310.6977.446" },
  // Method comparison (P-42): a slope CI that includes 1 and an intercept
  // CI that includes 0 show no proportional or constant difference; the
  // method needs a positive correlation and a linear relation (CUSUM).
  // DOI checked against Crossref on 2026-11-24.
  passingBablok1983: { label: "Passing & Bablok 1983, A new biometrical procedure for testing the equality of measurements from two different analytical methods, J Clin Chem Clin Biochem 21:709",
    url: "https://doi.org/10.1515/cclm.1983.21.11.709" },
  // Reliability ICC (P-44): the six forms and which question each answers.
  // DOI checked against Crossref on 2026-11-24.
  shroutFleiss1979: { label: "Shrout & Fleiss 1979, Intraclass correlations: uses in assessing rater reliability, Psychol Bull 86:420",
    url: "https://doi.org/10.1037/0033-2909.86.2.420" },

  // Quasi-Poisson (P-46): the variance is phi times the mean, phi
  // estimated from the data; the estimates stay, every SE grows by
  // sqrt(phi). DOI resolved to Biometrika 61(3):439-447, read 2026-11-24.
  wedderburn1974: { label: "Wedderburn 1974, Quasi-likelihood functions, generalized linear models, and the Gauss-Newton method, Biometrika 61:439",
    url: "https://doi.org/10.1093/biomet/61.3.439" },
  // Baseline-adjusted comparison (P-82): with a baseline, ANCOVA of the
  // follow-up beats follow-up alone and change scores. Crossref: BMJ
  // 323:1123-1124, read 2026-11-24.
  vickersAltman2001: { label: "Vickers & Altman 2001, Analysing controlled trials with baseline and follow up measurements, BMJ 323:1123",
    url: "https://doi.org/10.1136/bmj.323.7321.1123" },
  // Count and proportion models (P-86): analyse positives out of counted
  // with a binomial GLM, not a t test on percentages. Crossref: Ecology
  // 92(1):3-10, read 2026-11-24.
  wartonHui2011: { label: "Warton & Hui 2011, The arcsine is asinine: the analysis of proportions in ecology, Ecology 92:3",
    url: "https://doi.org/10.1890/10-0340.1" },
  // Negative binomial regression: MASS::glm.nb, the reference method.
  venablesRipley2002: { label: "Venables & Ripley 2002, Modern Applied Statistics with S, 4th ed., section 7.4",
    url: "https://doi.org/10.1007/978-0-387-21706-2" },
  // Mixed models for counts and proportions (P-129): a GLMM with the
  // experiment or animal as a random intercept; its estimates are
  // conditional on the group.
  bolker2009: { label: "Bolker et al. 2009, Generalized linear mixed models: a practical guide for ecology and evolution, Trends Ecol Evol 24:127",
    url: "https://doi.org/10.1016/j.tree.2008.10.008" },
  // Firth's logistic regression (P-89): finite, less biased estimates
  // under separation, shrunk toward no effect. Crossref: Biometrika
  // 80(1):27-38 and Stat Med 21(16):2409-2419, read 2026-11-24.
  firth1993: { label: "Firth 1993, Bias reduction of maximum likelihood estimates, Biometrika 80:27",
    url: "https://doi.org/10.1093/biomet/80.1.27" },
  heinzeSchemper2002: { label: "Heinze & Schemper 2002, A solution to the problem of separation in logistic regression, Stat Med 21:2409",
    url: "https://doi.org/10.1002/sim.1047" },
  // "What this means" of Wave 2 models (P-69). Log-linear (Poisson) models:
  // exp(coefficient) is a rate ratio, the multiplicative change in the
  // expected count per unit of exposure (McCullagh & Nelder, ch. 6).
  mccullaghNelder1989: { label: "McCullagh & Nelder 1989, Generalized Linear Models, 2nd ed., chapter 6 (log-linear models)",
    url: "https://doi.org/10.1007/978-1-4899-3242-6" },
  // Ordinal (proportional-odds) regression (P-88): the cumulative logit
  // model for ordered scores, its proportional-odds check against a
  // separate effect at each cut point, and the reference implementation
  // (ordinal::clm). Crossref: J R Stat Soc B 42(2):109-127 and Appl Stat
  // 39(2):205, read 2026-11-24.
  mccullagh1980: { label: "McCullagh 1980, Regression models for ordinal data, J R Stat Soc B 42:109",
    url: "https://doi.org/10.1111/j.2517-6161.1980.tb01109.x" },
  petersonHarrell1990: { label: "Peterson & Harrell 1990, Partial proportional odds models for ordinal response variables, Appl Stat 39:205",
    url: "https://doi.org/10.2307/2347760" },
  christensenOrdinal: { label: "Christensen, Cumulative link models for ordinal regression with the R package ordinal (CRAN vignette)",
    url: "https://cran.r-project.org/package=ordinal" },
  // Uncertainty carried through Remove baseline and Normalize (P-98): the
  // first-order propagation law, and why normalised or baseline-corrected
  // values are not independent replicates. Crossref: Br J Pharmacol
  // 175(7):987-993, read 2026-11-24.
  gum2008: { label: "JCGM 100:2008, Evaluation of measurement data: Guide to the expression of uncertainty in measurement (GUM), section 5.1",
    url: "https://www.bipm.org/en/committees/jc/jcgm/publications" },
  curtis2018: { label: "Curtis et al. 2018, Experimental design and analysis and their reporting II, Br J Pharmacol 175:987",
    url: "https://doi.org/10.1111/bph.14153" },
  // Quantal response: the ED50 (LD50) is the dose at which half of the
  // subjects respond; probits are normal deviates of the response share.
  bliss1934: { label: "Bliss 1934, The method of probits, Science 79:38",
    url: "https://doi.org/10.1126/science.79.2037.38" },
  // qPCR: 2^-ΔΔCq is the fold change of the target, normalised to the
  // reference gene(s), relative to the calibrator group.
  livakSchmittgen2001: { label: "Livak & Schmittgen 2001, Analysis of relative gene expression data using real-time quantitative PCR and the 2^-ΔΔCT method, Methods 25:402",
    url: "https://doi.org/10.1006/meth.2001.1262" },

  // Combining experiments (P-92): with few studies the Hartung-Knapp CI
  // keeps its coverage, the DerSimonian-Laird z CI does not; the
  // prediction interval shows the spread of true effects; I^2. Crossref:
  // BMC Med Res Methodol 14:25, BMJ 342:d549, Stat Med 21:1539-1558,
  // read 2026-11-24.
  intHout2014: { label: "IntHout, Ioannidis & Borm 2014, The Hartung-Knapp-Sidik-Jonkman method for random effects meta-analysis, BMC Med Res Methodol 14:25",
    url: "https://doi.org/10.1186/1471-2288-14-25" },
  riley2011: { label: "Riley, Higgins & Deeks 2011, Interpretation of random effects meta-analyses, BMJ 342:d549",
    url: "https://doi.org/10.1136/bmj.d549" },
  higginsThompson2002: { label: "Higgins & Thompson 2002, Quantifying heterogeneity in a meta-analysis, Stat Med 21:1539",
    url: "https://doi.org/10.1002/sim.1186" },

  // P-85: align each effect, rank, factorial ANOVA on the ranks; the
  // nonparametric two-way ANOVA with the interaction (checked 2026-11-24).
  wobbrock2011: { label: "Wobbrock, Findlater, Gergle & Higgins 2011, The aligned rank transform for "
    + "nonparametric factorial analyses using only ANOVA procedures, Proc. CHI 2011:143-146",
  url: "https://doi.org/10.1145/1978942.1978963" },
  // ART-C: contrasts after the aligned rank transform.
  elkin2021: { label: "Elkin, Kay, Higgins & Wobbrock 2021, An aligned rank transform procedure for "
    + "multifactor contrast tests, Proc. UIST 2021:754-768",
  url: "https://doi.org/10.1145/3472749.3474784" },

  // "What this means" for the assay modules and the kinds merged after
  // P-66 (report/meaningMore.ts, P-69). Each DOI was checked against its
  // Crossref record (title, journal, volume, first page) on 2026-11-24;
  // the EMA and CLSI pages were loaded the same day.
  // P is not the probability the null is true; P > 0.05 is not "no
  // difference" (the same sources as report/meaning.ts MEANING_SOURCES).
  greenland2016: { label: "Greenland et al. 2016, Statistical tests, P values, confidence intervals, and power: a guide to misinterpretations, Eur J Epidemiol 31:337",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4877414/" },
  amrhein2019: { label: "Amrhein, Greenland & McShane 2019, Scientists rise up against statistical significance, Nature 567:305",
    url: "https://doi.org/10.1038/d41586-019-00857-9" },
  // Standard curves: accept by back-calculated standards (±20%, ±25% at
  // the LLOQ), report only between LLOQ and ULOQ.
  ichM10: { label: "ICH M10 (2022), Bioanalytical method validation and study sample analysis (EMA/CHMP/ICH/172948/2019)",
    url: "https://www.ema.europa.eu/en/ich-m10-bioanalytical-method-validation-scientific-guideline" },
  // Z' = 1 - 3(SDpos + SDneg)/|mean pos - mean neg|; 0.5 to 1 excellent.
  zhang1999: { label: "Zhang, Chung & Oldenburg 1999, A simple statistical parameter for use in evaluation and validation of high throughput screening assays, J Biomol Screen 4:67",
    url: "https://doi.org/10.1177/108705719900400206" },
  // MIC: the lowest concentration with no visible growth in a two-fold
  // series; replicate MICs within one dilution agree.
  clsiM07: { label: "CLSI M07, Methods for dilution antimicrobial susceptibility tests for bacteria that grow aerobically",
    url: "https://clsi.org/standards/products/microbiology/documents/m07/" },
  // MIC50 / MIC90 from cumulative data; at least 10 isolates for MIC90.
  clsiM39: { label: "CLSI M39, Analysis and presentation of cumulative antimicrobial susceptibility test data",
    url: "https://clsi.org/standards/products/microbiology/documents/m39/" },
  // Growth curves: the logistic K and the doubling time ln 2 / K.
  sprouffske2016: { label: "Sprouffske & Wagner 2016, Growthcurver: an R package for obtaining interpretable metrics from microbial growth curves, BMC Bioinformatics 17:172",
    url: "https://doi.org/10.1186/s12859-016-1016-7" },
  zwietering1990: { label: "Zwietering et al. 1990, Modeling of the bacterial growth curve, Appl Environ Microbiol 56:1875",
    url: "https://doi.org/10.1128/aem.56.6.1875-1881.1990" },
  // Western blots: fold change against the loading reference; normalising
  // to one control lane inflates the variability.
  degasperi2014: { label: "Degasperi et al. 2014, Evaluating strategies to normalise biological replicates of Western blot data, PLoS ONE 9:e87293",
    url: "https://doi.org/10.1371/journal.pone.0087293" },
  // Synergy scores: the reference model decides what "synergy" means.
  ianevski2017: { label: "Ianevski et al. 2017, SynergyFinder: a web application for analyzing drug combination dose-response matrix data, Bioinformatics 33:2413",
    url: "https://doi.org/10.1093/bioinformatics/btx162" },
  yadav2015: { label: "Yadav et al. 2015, Searching for drug synergy in complex dose-response landscapes using an interaction potency model, Comput Struct Biotechnol J 13:504",
    url: "https://doi.org/10.1016/j.csbj.2015.09.001" },
  bliss1939: { label: "Bliss 1939, The toxicity of poisons applied jointly, Ann Appl Biol 26:585",
    url: "https://doi.org/10.1111/j.1744-7348.1939.tb06990.x" },
  // FDR: about q of the discoveries are expected to be false.
  benjaminiHochberg1995: { label: "Benjamini & Hochberg 1995, Controlling the false discovery rate, J R Stat Soc B 57:289",
    url: "https://doi.org/10.1111/j.2517-6161.1995.tb02031.x" },
  // Clustering: the silhouette and the gap statistic judge how well the
  // data support the clusters an algorithm returns.
  rousseeuw1987: { label: "Rousseeuw 1987, Silhouettes: a graphical aid to the interpretation and validation of cluster analysis, J Comput Appl Math 20:53",
    url: "https://doi.org/10.1016/0377-0427(87)90125-7" },
  tibshirani2001: { label: "Tibshirani, Walther & Hastie 2001, Estimating the number of clusters in a data set via the gap statistic, J R Stat Soc B 63:411",
    url: "https://doi.org/10.1111/1467-9868.00293" },
  // Wound healing: closure from the open area; migration and proliferation
  // both close a wound.
  jonkman2014: { label: "Jonkman et al. 2014, An introduction to the wound healing assay using live-cell microscopy, Cell Adh Migr 8:440",
    url: "https://doi.org/10.4161/cam.36224" },
  grada2017: { label: "Grada et al. 2017, Research techniques made simple: analysis of collective cell migration using the wound healing assay, J Invest Dermatol 137:e11",
    url: "https://doi.org/10.1016/j.jid.2016.11.020" },
  // Initial rates: the early, linear part of the progress curve.
  bisswanger2014: { label: "Bisswanger 2014, Enzyme assays, Perspectives in Science 1:41",
    url: "https://doi.org/10.1016/j.pisc.2014.02.005" },
  // Area under the curve by the trapezoid rule, and its SE from replicates.
  gpAuc: { label: "GraphPad Statistics Guide: Area under the curve",
    url: `${S}stat_area_under_the_curve.htm` },
  bailer1988: { label: "Bailer 1988, Testing for the equality of area under the curves when using destructive measurement techniques, J Pharmacokinet Biopharm 16:303",
    url: "https://doi.org/10.1007/BF01062139" },
  // Competing risks: cumulative incidence and Gray's test.
  gray1988: { label: "Gray 1988, A class of K-sample tests for comparing the cumulative incidence of a competing risk, Ann Stat 16:1141",
    url: "https://doi.org/10.1214/aos/1176350951" },
  fineGray1999: { label: "Fine & Gray 1999, A proportional hazards model for the subdistribution of a competing risk, J Am Stat Assoc 94:496",
    url: "https://doi.org/10.1080/01621459.1999.10474144" },
  // Random-effects meta-analysis.
  derSimonianLaird1986: { label: "DerSimonian & Laird 1986, Meta-analysis in clinical trials, Control Clin Trials 7:177",
    url: "https://doi.org/10.1016/0197-2456(86)90046-2" },
  // Smoothing: LOWESS and the smoothing spline by GCV describe a trend.
  cleveland1979: { label: "Cleveland 1979, Robust locally weighted regression and smoothing scatterplots, J Am Stat Assoc 74:829",
    url: "https://doi.org/10.1080/01621459.1979.10481038" },
  cravenWahba1978: { label: "Craven & Wahba 1978, Smoothing noisy data with spline functions, Numer Math 31:377",
    url: "https://doi.org/10.1007/BF01404567" },
  // Bootstrap confidence intervals.
  efron1987: { label: "Efron 1987, Better bootstrap confidence intervals, J Am Stat Assoc 82:171",
    url: "https://doi.org/10.1080/01621459.1987.10478410" },
  // Accelerated failure time models: a time ratio stretches survival time.
  wei1992: { label: "Wei 1992, The accelerated failure time model: a useful alternative to the Cox regression model in survival analysis, Stat Med 11:1871",
    url: "https://doi.org/10.1002/sim.4780111409" },
  // Relative potency: the ratio of two correlated estimates (Fieller) from
  // parallel curves; the drc implementation.
  fieller1954: { label: "Fieller 1954, Some problems in interval estimation, J R Stat Soc B 16:175",
    url: "https://doi.org/10.1111/j.2517-6161.1954.tb00159.x" },
  ritz2015: { label: "Ritz, Baty, Streibig & Gerhard 2015, Dose-response analysis using R, PLoS ONE 10:e0146021",
    url: "https://doi.org/10.1371/journal.pone.0146021" },
  // Repeatability and within-laboratory precision.
  blandAltman1996: { label: "Bland & Altman 1996, Statistics notes: measurement error, BMJ 313:744",
    url: "https://doi.org/10.1136/bmj.313.7059.744" },
} satisfies Record<string, Source>;

export type SourceKey = keyof typeof SRC;
