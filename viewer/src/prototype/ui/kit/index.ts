/**
 * Shared Kit Barrel (`ui/kit/index.ts`) — Sprint 8 Phase 0.
 * Consumed by Tracks A, B, C, and D with zero cross-track file overlap.
 */

export { createLazyModal } from "./lazy-modal";
export {
  FOLIO_PAGES,
  FolioFrame,
  type FolioFrameProps,
  type FolioPage,
  type FolioPageDef,
} from "./folio-frame";
export {
  InspectorFrame,
  type InspectorFrameProps,
} from "./inspector-frame";
export {
  GovernorIdentity,
  GovernorSeal,
  type GovernorIdentityProps,
  type GovernorSealProps,
} from "./governor-seal";
export { StateMark, type StateMarkProps } from "./state-mark";
export { PreviewBanner, type PreviewBannerProps } from "./preview-banner";
export {
  GOVERNOR_STATE_LABELS,
  formatCompactNumber,
  formatGovernorStateSummary,
  formatPolicyThroughput,
  formatQty,
  formatScore,
  formatSignedDelta,
  partyName,
  plural,
  resolveGovernorState,
  resolveParty,
  summarizeGovernorStates,
  type GovernorStateCounts,
  type Party,
} from "./format";
