/**
 * Tax Planning, Multi-Scenario What-If, Wealth Advisory & Quarterly Estimated Tax Engine.
 */
export { computeQuarterlyEstimates, splitExactCents } from './estimates.ts';
export { compareTaxScenarios } from './scenarios.ts';
export {
  assessIrmaa,
  buildBusinessExitScenarios,
  buildRothConversionScenarios,
  buildEntityComparisonScenarios,
} from './advisory.ts';
export { renderPlanningReportHtml } from './report-html.ts';
export type {
  QuarterNumber,
  AnnualizedPeriodInput,
  AnnualizedQuarterDetail,
  MidYearActualPayments,
  QuarterlyEstimatesInput,
  QuarterInstallment,
  StateEstimateSchedule,
  QuarterlyEstimatesResult,
  WhatIfScenarioInput,
  CompareScenariosInput,
  ScenarioComparisonRow,
  ScenarioComparisonMatrix,
  IrmaaTier,
  IrmaaAssessment,
  BusinessExitInput,
  InstallmentMultiYearSummary,
  BusinessExitComparison,
  RothConversionInput,
  RothConversionScenarioDetail,
  RothConversionComparison,
  EntityComparisonInput,
  EntityCandidateDetail,
  EntityComparisonResult,
  PlanningReportInput,
} from './types.ts';
