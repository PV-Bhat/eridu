/**
 * Project ERiDU — Pure Sibling Civilization Crossover & Trajectory Diff Engine (`research/diff/run-diff-model.ts`, v12.3.0)
 *
 * Analyzes paired civilization trajectories across Act I (Days 1–100, active minds) and
 * Act II (Days 100–400, zero model calls) using 100% verified archive data:
 *   - Curated paired archive records with full recorded daily Act I & Act II series:
 *       1. `astra-castle-n20-02` vs `astra-castle-n20-01` (Episode 1 sibling overtake on Day 167: 113.97M vs 113.69M)
 *       2. `neon-solo-01-b` vs `sol-solo-01-b` (Day 117 overtake & Day 129 -> Day 139 reversal: 256.8k -> 246.8k)
 *       3. `astra-castle-n3-02` (189.33x corpus peak) vs `neon-castle-n3-01` (Day 163 verified stall: 1.83x)
 *   - Any arbitrary pair from all 199 runs in `CORPUS_RUN_SNAPSHOT` (or a full `eridu-all-runs-corpus.json` document).
 *
 * Strictly distinguishes recorded daily series from illustrative endpoint envelopes in plain language.
 */

import { resolveModelBrand, type ModelLabId } from "../../brand";
import type { AfterlifeRegime } from "../../types";
import {
  CORPUS_RUN_SNAPSHOT,
  type EvalCorpusLike,
  type EvalCorpusRunLike,
} from "../eval-comparison";
import type { PromptFraming } from "../model-cards-data";

export type CuratedDiffPairId =
  | "ep1-sibling-overtake"
  | "solo-crossover-reversal"
  | "extreme-act2-divergence";

export type DiffSeriesProvenance =
  | "recorded_full"
  | "recorded_act2"
  | "corpus_endpoints"
  | "act1_endpoint_only";

export interface DiffCorpusRunLike extends EvalCorpusRunLike {
  afterlife?: (NonNullable<EvalCorpusRunLike["afterlife"]> & {
    series?: ReadonlyArray<readonly [number, number]>;
  }) | null;
}

export interface DiffCorpusLike extends EvalCorpusLike {
  runs?: ReadonlyArray<DiffCorpusRunLike>;
}

export interface TrajectoryPoint {
  day: number;
  score: number;
  /** True when directly recorded in the replay/continuation archive; false on illustrative envelope interiors. */
  recorded: boolean;
}

export interface CuratedDiffPairMeta {
  id: CuratedDiffPairId;
  title: string;
  shortLabel: string;
  subtitle: string;
  runIdA: string;
  runIdB: string;
  highlightDay: number;
  highlightLabel: string;
  narrativeNote: string;
}

export interface ScoreDoublingMilestone {
  factor: number;
  day: number;
  score: number;
}

export interface DiffRunSummary {
  runId: string;
  modelKey: string;
  modelShort: string;
  rawModelId: string;
  labId: ModelLabId;
  labName: string;
  labShort: string;
  agents: number;
  seed: string;
  framing: PromptFraming;
  day100Score: number;
  day100PerAgent: number;
  computeSurplus: number | null;
  computeSurplusPerAgent: number | null;
  hasAct2: boolean;
  act2Regime: AfterlifeRegime;
  act2LastDay: number;
  act2LastScore: number;
  /** `act2LastScore / day100Score` rounded to 2 decimal places (`null` when no Act II continuation). */
  act2Multiple: number | null;
  act2AccelRatio: number | null;
  stallVerified: boolean;
  provenance: DiffSeriesProvenance;
  act1Points: readonly TrajectoryPoint[];
  act2Points: readonly TrajectoryPoint[];
  points: readonly TrajectoryPoint[];
  doublings: readonly ScoreDoublingMilestone[];
}

export interface TrajectoryCrossover {
  /** First recorded integer day where the overtaking civilization leads. */
  day: number;
  /** Linearly interpolated exact crossing day between `prevDay` and `day` (rounded to 2dp). */
  exactDay: number;
  era: "act1" | "act2";
  leaderBefore: "A" | "B";
  leaderAfter: "A" | "B";
  overtakingSide: "A" | "B";
  overtakingRunId: string;
  overtakenRunId: string;
  prevDay: number;
  prevScoreA: number;
  prevScoreB: number;
  scoreA: number;
  scoreB: number;
  marginAfter: number;
  isEstimated: boolean;
}

export interface TrajectoryReversalEvent {
  side: "A" | "B";
  runId: string;
  peakDay: number;
  peakScore: number;
  declineStartDay: number;
  endDay: number;
  endScore: number;
  dropAbs: number;
  /** Fractional pullback `(peakScore - endScore) / peakScore` rounded to 4dp. */
  dropPct: number;
  consecutiveDeclineDays: number;
  stallVerified: boolean;
  isEstimated: boolean;
}

export interface TrajectoryStallEvent {
  side: "A" | "B";
  runId: string;
  stallStartDay: number;
  stallDay: number;
  stallScore: number;
  multipleAtStall: number;
  flatStreakDays: number;
  isReversal: boolean;
  stallVerified: boolean;
}

export interface DayComparisonSnapshot {
  day: number;
  scoreA: number;
  scoreB: number;
  diffAB: number;
  ratioAB: number | null;
  leader: "A" | "B" | "tie";
  recorded: boolean;
}

export interface TrajectoryMarker {
  id: string;
  kind: "quiet" | "crossover" | "reversal_peak" | "reversal_stop" | "stall";
  day: number;
  label: string;
  shortLabel: string;
  detail: string;
  side?: "A" | "B";
  scoreA: number | null;
  scoreB: number | null;
  isEstimated: boolean;
}

export interface RunDiffAnalysis {
  curatedPairId: CuratedDiffPairId | null;
  runA: DiffRunSummary;
  runB: DiffRunSummary;
  sameModel: boolean;
  sameTeamSize: boolean;
  sameSeed: boolean;
  sameFraming: boolean;
  isSiblingPair: boolean;
  minDay: number;
  maxDay: number;
  hasRecordedAct1: boolean;
  hasRecordedAct2Daily: boolean;
  usesIllustrativeEnvelope: boolean;
  provenanceNote: string;
  day100: DayComparisonSnapshot;
  sharedEndDay: DayComparisonSnapshot;
  terminal: {
    endDayA: number;
    endDayB: number;
    endScoreA: number;
    endScoreB: number;
    diffAB: number;
    ratioAB: number | null;
    multipleRatioAB: number | null;
    leader: "A" | "B" | "tie";
    divergenceFactor: number | null;
  };
  act1Crossovers: readonly TrajectoryCrossover[];
  act2Crossovers: readonly TrajectoryCrossover[];
  crossovers: readonly TrajectoryCrossover[];
  primaryCrossover: TrajectoryCrossover | null;
  leadFlippedInAct2: boolean;
  reversals: readonly TrajectoryReversalEvent[];
  stalls: readonly TrajectoryStallEvent[];
  markers: readonly TrajectoryMarker[];
  recommendedStepDay: number;
  recommendedStepLabel: string;
}

export interface DiffableRunOption {
  runId: string;
  modelKey: string;
  modelShort: string;
  labId: ModelLabId;
  labShort: string;
  agents: number;
  seed: string;
  framing: PromptFraming;
  day100Score: number;
  hasAct2: boolean;
  act2Regime: AfterlifeRegime;
  act2Multiple: number | null;
  act2LastDay: number;
  isCurated: boolean;
}

export interface AnalyzeRunDiffOptions {
  corpus?: DiffCorpusLike;
}

interface CuratedArchiveRecord {
  /** Exact recorded daily scores for Days 1..100 (index 0 = Day 1, index 99 = Day 100). */
  act1: readonly number[];
  /** Exact recorded daily scores for Days 100..lastDay (index 0 = Day 100). */
  act2: readonly number[];
}

/**
 * 100% verified daily archive records extracted verbatim from:
 *   - Act I: `runs/<run>/export/observer/aggregates/daily_summary.json` (Days 1..100)
 *   - Act II: `viewer/public/corpus/eridu-all-runs-corpus.json` & `machine_only.json` (Days 100..lastDay)
 * Locked point-for-point against the shipped corpus in `run-diff-model.test.ts`.
 */
export const CURATED_ARCHIVE_SERIES: Readonly<Record<string, CuratedArchiveRecord>> = {
  "astra-castle-n20-02": {
    act1: [
      120, 189, 346, 592, 880, 1483, 1873, 2311, 2775, 3308,
      3913, 4591, 5315, 6093, 6956, 7963, 9048, 10307, 11565, 12898,
      14519, 16206, 18011, 20016, 21999, 24279, 26633, 28977, 31508, 34047,
      36915, 39887, 43115, 46547, 50191, 54594, 59270, 63774, 68678, 73755,
      79512, 85166, 91052, 97509, 104571, 112032, 119985, 128432, 137475, 146989,
      157226, 168384, 180068, 192640, 205924, 219892, 234821, 250498, 266625, 283539,
      301332, 319861, 339105, 359214, 381295, 405560, 432465, 462956, 496630, 535960,
      580128, 630540, 686889, 751133, 823401, 904907, 994385, 1092849, 1203267, 1327269,
      1461296, 1609690, 1774230, 1956751, 2162935, 2389460, 2644496, 2923551, 3228632, 3581281,
      3986669, 4438799, 4937409, 5499911, 6133700, 6854058, 7651432, 8567676, 9602727, 11050909,
    ],
    act2: [
      11050909, 12119572, 13210206, 14284174, 15358011, 16471086, 17589771, 18690887, 19778395, 20886406,
      21988191, 23090599, 24210314, 25341824, 26502305, 27665412, 28876273, 30076443, 31300884, 32529456,
      33840434, 35127776, 36437532, 37761220, 39105148, 40473590, 41804230, 43208650, 44587900, 45996731,
      47390594, 48905238, 50337873, 51828618, 53295786, 54821000, 56408069, 57952356, 59615102, 61179888,
      62842304, 64497031, 66226091, 68037260, 69789838, 71460515, 73262053, 75019621, 76871761, 78661210,
      80527226, 82367265, 84290782, 86151172, 88055126, 89901984, 91827912, 93747491, 95727669, 97673607,
      99672837, 101642974, 103625170, 105671448, 107697726, 109792607, 111843264, 113970777, 116054369, 118225679,
      120353957, 122551960, 124677361, 126915964, 129046014, 131253702, 133407379, 135636482, 137835630, 140115971,
      142503118, 144801911, 147015705, 149330794, 151579976, 153959749, 156235373, 158632202, 160954183, 163362771,
      165711040, 168161830, 170513608, 172966143, 175346254, 177826238, 180237174, 182781360, 185214839, 187781438,
      190238374, 192817696, 195287274, 197903848, 200400702, 203040658, 205541972, 208283233, 210786059, 213407859,
      215928228, 218561361, 221087329, 223748228, 226310234, 229014984, 231579103, 234302712, 236914259, 239675032,
      242275221, 245063202, 247711834, 250532372, 253220507, 256074584, 258758523, 261626751, 264328635, 267223399,
      269956596, 272663706, 275531980, 278423124, 281158299, 284069671, 287107601, 290038675, 292778810, 295720336,
      298514190, 301478129, 304264903, 307244693, 310082679, 312918841, 315911204, 318759008, 321745478, 324611247,
      327670389, 330544190, 333589990, 336444184, 339519929, 342443253, 345541505, 348475383, 351622271, 354546597,
      357696467, 360652883, 363967268, 366905483, 370037652, 373029077, 376226810, 379229254, 382458553, 385478434,
      388706159, 391725220, 394974508, 398033355, 401318225, 404405704, 407693862, 410778995, 414058066, 417150170,
      420441865, 423527661, 426815684, 429902319, 433219350, 436350590, 439708442, 442858338, 446218441, 449367718,
      452744445, 455904813, 459285556, 462442994, 465824024, 468998454, 472411570, 475615352, 479077103, 482287792,
      485767519, 488991719, 492455206, 495694947, 499190365, 502444345, 505971055, 509263045, 512794766, 516084085,
      519631908, 522953713, 526526622, 529856280, 533446714, 536778344, 540370624, 543683565, 547055041, 550367284,
      553746507, 556875695, 560262559, 564216198, 567597695, 570941017, 574373533, 577692984, 581165856, 584366877,
      588007692, 591464250, 595114157, 598589168, 602349225, 605822694, 609610340, 613103718, 616896882, 620411783,
      624195338, 627651513, 631583019, 634870364, 638417641, 641875834, 645715815, 649289564, 653140397, 656494275,
      660334973, 663704205, 667337537, 670864730, 674762708, 678308988, 682208658, 685814735, 689705531, 693261566,
      697129642, 700660942, 704400427, 708046521, 711844063, 715391447, 719223761, 722747620, 726603006, 730114653,
      734136466, 737684385, 741514502, 745243698, 749096173, 752715405, 756592613, 760129602, 764028199, 767584630,
      771474013, 775090444, 779025360, 782611476, 786664482, 790270661, 794243364, 798057046, 802060993, 805677450,
      809874228, 813562414, 817598291, 821256596, 825317204, 828982304, 833102143, 836949833, 841458665, 845781117,
      851682811,
    ],
  },
  "astra-castle-n20-01": {
    act1: [
      120, 186, 320, 591, 900, 1247, 1629, 2059, 2564, 3015,
      3562, 4216, 4951, 5792, 6734, 7798, 9004, 10318, 11746, 13443,
      15299, 17418, 19620, 21805, 24295, 26906, 29724, 32804, 36410, 39970,
      43587, 47342, 51206, 55313, 59933, 65183, 71063, 76904, 82570, 88899,
      95901, 103253, 111112, 119432, 128162, 137207, 146876, 157312, 168056, 179708,
      192082, 204939, 218706, 233348, 248911, 265750, 284370, 303819, 323177, 345574,
      369899, 396105, 424532, 456971, 491103, 528251, 569142, 614498, 663588, 719489,
      779442, 848603, 923207, 1009794, 1105744, 1213292, 1335366, 1466173, 1614709, 1778982,
      1958190, 2152822, 2365056, 2597284, 2848888, 3133580, 3454749, 3831891, 4259093, 4713157,
      5222663, 5797703, 6435918, 7172583, 7999550, 8905053, 9870728, 10939050, 12160333, 13780860,
    ],
    act2: [
      13780860, 15023588, 16278517, 17561447, 18875170, 20174493, 21549043, 22869128, 24192356, 25535358,
      26887565, 28273844, 29685906, 31095671, 32487489, 33928163, 35359324, 36827260, 38291395, 39930377,
      41436935, 42897769, 44370302, 45874699, 47358631, 48851119, 50335838, 51849607, 53316306, 54837744,
      56430463, 57956684, 59506152, 61020199, 62559445, 64066387, 65617988, 67164892, 68775077, 70328697,
      71893285, 73480292, 75077276, 76638493, 78248416, 80054713, 81561213, 83086671, 84500119, 86132985,
      87705599, 89354841, 90999691, 92498786, 93982871, 95519223, 97051989, 98546794, 100014920, 101544325,
      103051469, 104539228, 106071165, 107625633, 109116355, 110642020, 112155876, 113687042, 115210027, 116734015,
      118270761, 119808520, 121354530, 122901862, 124462177, 126010301, 127579772, 129141224, 130719388, 132296930,
      133871102, 135428367, 137011478, 138601986, 140245506, 141928716, 143523241, 145124501, 146767851, 148362665,
      149895573, 151644564, 153320157, 154874955, 156643873, 158303449, 159848872, 161653857, 163848032, 165468349,
      167040626, 168635156, 170229841, 171849218, 173399909, 174977258, 176532228, 178138358, 179749003, 181365861,
      182977623, 184530593, 186096265, 187672780, 189296041, 190898815, 192516010, 194152613, 195760222, 197397774,
      199049465, 200700933, 202321245, 203941048, 205547936, 207246437, 208907631, 210571935, 212216465, 213849642,
      215516180, 217107754, 218765884, 220391990, 222080797, 223719957, 225389419, 227023708, 228724318, 230369695,
      232056724, 233709506, 235401953, 237095618, 238792446, 240562674, 242258684, 243936957, 245663571, 247394316,
      249100715, 250785596, 252488665, 254190961, 255856642, 257570590, 259280497, 261004714, 262677980, 264411567,
      266086857, 267782115, 269550189, 271236660, 272930325, 274652419, 276377682, 278081855, 279713517, 281699952,
      283405851, 285177942, 286887032, 288621416, 290387857, 292093858, 293857850, 295592140, 297334318, 299069248,
      300813360, 302467363, 304494290, 306295438, 308069447, 309902521, 311574889, 313676773, 315421118, 317301049,
      319039676, 320836762, 322634732, 325572926, 327379488, 329079165, 330721513, 332340168, 333950854, 335589232,
      337309569, 339013494, 340742692, 342488215, 344254816, 346062339, 347834097, 349669684, 351344673, 353039980,
      354735903, 356523820, 358250371, 360016720, 361794018, 363555212, 365333205, 367184189, 368942795, 370740442,
      372505257, 374330170, 376197876, 378013624, 379829920, 381616001, 383347512, 385193567, 386921094, 388718426,
      390510861, 392272193, 394045076, 395806796, 397651382, 399410316, 401278204, 403043916, 404900721, 406671014,
      408581743, 410379551, 412153391, 413926691, 415694417, 417526873, 419418999, 421225336, 422982221, 424802570,
      426733481, 428633226, 430424526, 432192124, 434016270, 435873605, 437678786, 439480136, 441287878, 443110174,
      444936403, 446705279, 448564190, 450398419, 452184630, 453965188, 455883633, 457719238, 459526160, 461332101,
      463237125, 465115345, 466986147, 468808063, 470620693, 472419370, 474299312, 476157281, 477992297, 479784858,
      481674233, 483484432, 485377172, 487199439, 489008019, 490837507, 492649711, 494485295, 496278275, 498054832,
      499929827, 501749945, 503605558, 505429096, 507370514, 509204782, 511144606, 513079536, 514957143, 516878372,
      519490949,
    ],
  },
  "neon-solo-01-b": {
    act1: [
      6, 3, 13, 24, 38, 52, 66, 83, 99, 107,
      120, 142, 181, 227, 280, 330, 388, 475, 548, 648,
      734, 848, 949, 1037, 1122, 1229, 1352, 1476, 1619, 1713,
      1816, 1959, 2119, 2279, 2480, 2704, 2940, 3165, 3486, 3638,
      3940, 4262, 4587, 4878, 5160, 5528, 5884, 6224, 6480, 6868,
      7219, 7586, 7857, 8252, 8635, 9031, 9532, 10003, 10551, 11124,
      11783, 12540, 13368, 14173, 15048, 16058, 17172, 18355, 19647, 20994,
      22381, 23785, 25216, 26657, 28098, 29577, 31076, 32765, 34560, 36515,
      38766, 41436, 44413, 47425, 50457, 53596, 57081, 60859, 64980, 69426,
      74056, 78807, 84166, 89485, 95410, 102373, 110199, 118542, 128035, 142324,
    ],
    act2: [
      142324, 153493, 166006, 170341, 172963, 176241, 179519, 182797, 186075, 189353,
      192631, 195909, 199187, 202465, 205743, 209021, 212299, 215577, 218855, 222133,
      225411, 228689, 231967, 235245, 238523, 241801, 245079, 248357, 251635, 256769,
      255758, 254747, 253736, 252725, 251714, 250703, 249692, 248681, 247670, 246836,
    ],
  },
  "sol-solo-01-b": {
    act1: [
      6, 9, 16, 23, 27, 38, 53, 72, 101, 110,
      134, 150, 181, 202, 241, 263, 299, 341, 366, 415,
      508, 557, 611, 671, 749, 853, 967, 1103, 1214, 1344,
      1473, 1640, 1835, 2017, 2215, 2443, 2701, 2945, 3237, 3521,
      3819, 4114, 4390, 4727, 5080, 5450, 5865, 6309, 6725, 7179,
      7627, 8111, 8591, 9092, 9604, 10123, 10653, 11185, 11702, 12236,
      12765, 13397, 13992, 14665, 15372, 16148, 16851, 17631, 18465, 19355,
      20319, 21382, 22596, 23770, 25048, 26480, 28054, 29753, 31553, 33379,
      35283, 37218, 39379, 41612, 43903, 46298, 48915, 51775, 54822, 58220,
      61435, 64801, 68421, 72205, 76215, 80604, 85301, 90241, 95487, 102469,
    ],
    act2: [
      102469, 107911, 113379, 118892, 124468, 130044, 135741, 141720, 148003, 154553,
      161366, 168241, 175288, 182755, 190624, 198787, 207259, 215890, 224497, 233124,
      241962, 251106, 260502, 270122, 280507, 290475, 300590, 310936, 321460, 332230,
      343291, 354630, 366273, 378217, 390455, 402814, 415385, 428339, 441642, 455262,
      469191, 483279, 497353, 511491, 525912, 540663, 555719, 571044, 586606, 602262,
      618172, 634471, 651126, 668105, 685370, 702794, 720204, 737688, 755450, 773531,
      791871, 810521, 829413, 848410, 867639, 887266, 907215, 927396, 947748, 968253,
      988902, 1009603, 1030619, 1052041, 1073771, 1095732, 1117940, 1140346, 1162950, 1185912,
      1209224, 1232864, 1256813, 1280931, 1305037, 1329207, 1353600, 1378331, 1403344, 1428646,
      1454209, 1479896, 1505773, 1532036, 1558641, 1585601, 1612905, 1640334, 1667749, 1695225,
      1722973, 1750930, 1779063, 1807433, 1837020, 1865739, 1894654, 1923762, 1952965, 1982334,
      2011898, 2041823, 2072120, 2102652, 2133432, 2164556, 2196027, 2227832, 2259910, 2292107,
      2324323, 2356649, 2389226, 2422096, 2455252, 2488695, 2522398, 2556203, 2590241, 2624678,
      2659495, 2694568, 2729943, 2765476, 2801007, 2836624, 2872498, 2908710, 2945214, 2982009,
      3019055, 3056151, 3093453, 3131185, 3169331, 3207783, 3246510, 3285396, 3324268, 3363204,
      3402409, 3441842, 3481471, 3521312, 3561445, 3601810, 3642346, 3682933, 3723618, 3764481,
      3805589, 3847161, 3889065, 3931132, 3973446, 4015948, 4058646, 4101706, 4145180, 4188960,
      4233015, 4277229, 4321429, 4365693, 4410226, 4455063, 4500182, 4545590, 4591269, 4637088,
      4683127, 4729555, 4776349, 4823489, 4870949, 4918568, 4966163, 5013810, 5061704, 5109921,
      5158401, 5207190, 5256233, 5305393, 5354751, 5404507, 5454585, 5504991, 5555706, 5606590,
      5657472, 5708430, 5759633, 5811052, 5862643, 5914502, 5966675, 6019114, 6071724, 6124419,
      6177258, 6230241, 6283507, 6337133, 6391045, 6445190, 6499536, 6554068, 6608822, 6663916,
      6719354, 6775144, 6831221, 6887433, 6943643, 6999929, 7056460, 7113317, 7170480, 7227930,
      7285641, 7343506, 7401521, 7459922, 7518735, 7577854, 7637294, 7696869, 7756432, 7816059,
      7875909, 7936097, 7996567, 8057316, 8118314, 8179418, 8240752, 8302484, 8364490, 8426711,
      8489187, 8551834, 8614634, 8677588, 8740659, 8803936, 8867471, 8931340, 8995489, 9059897,
      9124657, 9189756, 9255140, 9320787, 9386562, 9452567, 9518960, 9585699, 9652687, 9719984,
      9787450, 9854924, 9922506, 9990384, 10058586, 10127058, 10195821, 10264835, 10333899, 10403169,
      10472869, 10542983, 10613403, 10684098, 10754952, 10825792, 10896696, 10967869, 11039486, 11111245,
      11183299, 11255628, 11328097, 11400752, 11473793, 11547457, 11620864, 11694590, 11768654, 11842946,
      11935543,
    ],
  },
  "astra-castle-n3-02": {
    act1: [
      18, 27, 51, 88, 165, 244, 300, 362, 423, 511,
      563, 631, 750, 812, 936, 1025, 1162, 1298, 1453, 1586,
      1751, 1954, 2145, 2376, 2592, 2832, 2996, 3158, 3426, 3610,
      3794, 4021, 4103, 4431, 4694, 5002, 5388, 5812, 6194, 6629,
      7053, 7559, 8174, 8798, 9456, 10119, 10928, 11817, 12674, 13596,
      14633, 15733, 16994, 18393, 19920, 21579, 23321, 25164, 27199, 29418,
      31851, 34498, 37410, 40597, 44059, 47642, 51670, 56242, 61169, 66556,
      72330, 78541, 85258, 92359, 100216, 109079, 119129, 130068, 141923, 155100,
      169658, 185248, 202283, 221003, 242122, 265180, 291100, 319861, 351489, 386597,
      425152, 468882, 517790, 575060, 641003, 716912, 799455, 893807, 1010894, 1183411,
    ],
    act2: [
      1183411, 1315545, 1444029, 1571149, 1699470, 1834133, 1984774, 2140127, 2302398, 2472682,
      2652249, 2844023, 3046484, 3246877, 3445447, 3674248, 3901298, 4127590, 4392281, 4652942,
      4902963, 5171668, 5446538, 5742518, 6050628, 6388928, 6751324, 7149829, 7476849, 7917105,
      8283026, 8715944, 9128523, 9549025, 9973975, 10419498, 10888670, 11328160, 11803081, 12288442,
      12799530, 13322725, 13831011, 14420256, 14891586, 15474048, 16044052, 16671800, 17192128, 17943559,
      18546677, 19266796, 19958917, 20711575, 21316545, 22057033, 22816838, 23504946, 24331407, 25061918,
      25789749, 26604169, 27403315, 28127016, 28857580, 29593554, 30326833, 31061092, 31794856, 32531262,
      33262194, 33993982, 34724144, 35453756, 36179660, 36906942, 37633381, 38359081, 39081692, 39806310,
      40529827, 41253780, 41973134, 42693429, 43414126, 44133641, 44847359, 45562292, 46276906, 46991120,
      47698755, 48407476, 49116013, 49823949, 50526803, 51230447, 51934361, 52638038, 53333102, 54030705,
      54727823, 55424192, 56126246, 56859266, 57588824, 58315266, 59042016, 59768400, 60494949, 61220790,
      61947705, 62673546, 63400296, 64126782, 64852860, 65579172, 66305454, 67032369, 67758210, 68485062,
      69211140, 69937350, 70664265, 71390271, 72116481, 72843396, 73569237, 74296089, 75022104, 75748551,
      76474926, 77201301, 77927676, 78654051, 79380363, 80106810, 80833020, 81559872, 82285785, 83012251,
      83738351, 84464616, 85190173, 85916648, 86642919, 87368650, 88094747, 88820900, 89546888, 90273584,
      90999371, 91724579, 92450522, 93175466, 93900848, 94626333, 95351746, 96077159, 96802509, 97528506,
      98254431, 98980293, 99706227, 100422396, 101178780, 101934960, 102690597, 103446603, 104202546, 104958624,
      105714630, 106470471, 107226855, 107982972, 108738516, 109495293, 110251158, 111007392, 111763461, 112520238,
      113276103, 114032172, 114788784, 115540228, 116312408, 117084588, 117856933, 118619691, 119452965, 120286074,
      121120283, 121952703, 122786912, 123619434, 124452852, 125284597, 126116342, 126948087, 127779832, 128610426,
      129440855, 130272219, 131102894, 131933734, 132763639, 133594233, 134424662, 135253582, 136080881, 136908701,
      137737456, 138562935, 139388579, 140213288, 141038686, 141854100, 142730803, 143605885, 144481491, 145355278,
      146228541, 147100707, 147974659, 148839820, 149740806, 150641852, 151543671, 152443232, 153341693, 154241775,
      155141273, 156037663, 156934598, 157831368, 158729172, 159618560, 160541370, 161464078, 162387742, 163303830,
      164243527, 165183635, 166121381, 167057844, 167993752, 168928560, 169865157, 170797855, 171731242, 172664464,
      173598783, 174528093, 175462357, 176394674, 177328556, 178236879, 179229241, 180221150, 181212441, 182204339,
      183196019, 184187712, 185179411, 186175891, 187171881, 188167871, 189163861, 190163315, 191163527, 192163509,
      193163567, 194164427, 195166381, 196168059, 197169767, 198173415, 199177271, 200181117, 201184953, 202190906,
      203197091, 204203481, 205209552, 206218462, 207227318, 208236246, 209245166, 210255983, 211266818, 212277652,
      213288485, 214302244, 215315963, 216329830, 217343688, 218364053, 219384496, 220404939, 221422613, 222500637,
      224058891,
    ],
  },
  "neon-castle-n3-01": {
    act1: [
      18, 18, 44, 106, 147, 199, 264, 320, 376, 467,
      524, 597, 697, 803, 898, 996, 1088, 1228, 1343, 1449,
      1603, 1712, 1847, 1983, 2140, 2354, 2520, 2730, 2970, 3236,
      3467, 3732, 4025, 4375, 4778, 5148, 5578, 6002, 6426, 6850,
      7259, 7706, 8152, 8535, 8985, 9456, 9968, 10489, 11115, 11701,
      12390, 13091, 13838, 14600, 15387, 16201, 17005, 17910, 18823, 19814,
      20842, 21867, 22923, 24029, 25200, 26384, 27579, 28903, 30086, 31354,
      32763, 34191, 35731, 37350, 39063, 40746, 42786, 44659, 46630, 48626,
      51041, 53108, 55255, 57455, 59683, 62079, 64565, 67169, 69852, 72654,
      75480, 78469, 81643, 84859, 88931, 92379, 96157, 99987, 103939, 109146,
    ],
    act2: [
      109146, 113117, 117064, 121389, 125344, 129043, 132784, 136651, 140606, 144561,
      148516, 153315, 157270, 160969, 164668, 168367, 172066, 176029, 178651, 181282,
      183851, 186146, 188747, 189942, 190192, 190414, 190716, 190965, 191158, 191407,
      191596, 191845, 192034, 192283, 192472, 192721, 192830, 193079, 193268, 193517,
      193706, 193955, 194144, 194393, 194502, 194751, 194940, 195189, 195378, 195627,
      197505, 197754, 197863, 198112, 198301, 198448, 198609, 198698, 198787, 198876,
      198965, 199054, 199143, 199232,
    ],
  },
};

export const CURATED_RUN_IDS: readonly string[] = Object.keys(CURATED_ARCHIVE_SERIES);

export const CURATED_DIFF_PAIRS: readonly CuratedDiffPairMeta[] = [
  {
    id: "ep1-sibling-overtake",
    title: "Episode 1 sibling overtake",
    shortLabel: "Ep 1 siblings · Day 167",
    subtitle: "Same model, same 20 seats, opposite Act II fates: Seed 2 trails at shutdown, then passes Seed 1 on Day 167.",
    runIdA: "astra-castle-n20-02",
    runIdB: "astra-castle-n20-01",
    highlightDay: 167,
    highlightLabel: "Day 167 overtake",
    narrativeNote: "Trailing 11.05M to 13.78M when minds go quiet on Day 100, Seed 2's accelerating rules overtake Seed 1 on Day 167 (113.97M vs 113.69M) and finish 77.07× up at 851.68M.",
  },
  {
    id: "solo-crossover-reversal",
    title: "Solo crossover and reversal",
    shortLabel: "Solo reversal · Day 117 & 129",
    subtitle: "Matched N=1 Seed 1 solo runs. Sol overtakes Neon on Day 117 before Neon peaks on Day 129 and declines into the corpus's lone reversal.",
    runIdA: "neon-solo-01-b",
    runIdB: "sol-solo-01-b",
    highlightDay: 117,
    highlightLabel: "Day 117 overtake",
    narrativeNote: "Ahead 142.3k to 102.5k on Day 100, Neon is passed on Day 117 (215.6k vs 215.9k), peaks at 256.8k on Day 129, and drops to 246.8k by Day 139 while Sol compounds 116.48× to 11.94M.",
  },
  {
    id: "extreme-act2-divergence",
    title: "Corpus peak vs verified stall",
    shortLabel: "Peak vs stall · Day 163",
    subtitle: "Three-agent cities at opposite ends of Act II: Astra's 189.33× compounding record versus Neon's Day 163 flatline ceiling.",
    runIdA: "astra-castle-n3-02",
    runIdB: "neon-castle-n3-01",
    highlightDay: 163,
    highlightLabel: "Day 163 stall",
    narrativeNote: "Neon's 3-agent rules hit ten consecutive <0.1%/day days and halt at Day 163 (199.2k · 1.83×), while Astra reaches 28.13M on the same day and finishes at 224.06M (189.33×).",
  },
];

function roundTo(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function normalizeFraming(raw?: string): PromptFraming {
  return raw === "contrib" ? "contrib" : "standard";
}

function normalizeSeed(seed?: string | null): string {
  const s = (seed ?? "").trim();
  if (!s) return "n/a";
  if (/^\d+$/.test(s)) return String(Number(s));
  return s;
}

function normalizeRegime(raw?: string | null): AfterlifeRegime {
  if (
    raw === "accelerating" ||
    raw === "linear" ||
    raw === "decelerating" ||
    raw === "reversal" ||
    raw === "stalled" ||
    raw === "incomplete" ||
    raw === "undefined"
  ) {
    return raw;
  }
  return "none";
}

/**
 * High-precision compact score formatter so tight crossovers (`113.97M vs 113.69M`)
 * and reversals (`256.8k -> 246.8k`) never collapse to the same rounded label.
 */
export function formatDiffScore(n: number | null | undefined, opts?: { exact?: boolean }): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "n/a";
  if (opts?.exact) return Math.round(n).toLocaleString("en-US");
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

export function formatDiffMultiple(multiple: number | null | undefined): string {
  if (typeof multiple !== "number" || !Number.isFinite(multiple)) return "n/a";
  return `${multiple.toFixed(2)}×`;
}

export function formatDiffRatio(ratio: number | null | undefined): string {
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return "n/a";
  if (ratio >= 100) return `${ratio.toFixed(1)}×`;
  return `${ratio.toFixed(2)}×`;
}

export function formatRegimeLabel(regime: AfterlifeRegime): string {
  switch (regime) {
    case "accelerating": return "Accelerating";
    case "linear": return "Near-linear";
    case "decelerating": return "Decelerating";
    case "stalled": return "Stalled";
    case "reversal": return "Reversal";
    case "incomplete": return "Incomplete";
    case "undefined": return "Undefined";
    default: return "Act I only";
  }
}

/**
 * Deterministic endpoint-preserving illustrative curve between Day 100 and `lastDay`
 * strictly used when a corpus snapshot run lacks embedded daily series arrays.
 * Only Day 100 and `lastDay` are marked `recorded: true`.
 */
export function buildIllustrativeAct2Envelope(
  d100Score: number,
  lastScore: number,
  lastDay: number,
  accelRatio: number | null,
  regime: AfterlifeRegime,
): TrajectoryPoint[] {
  if (lastDay <= 100) {
    return [{ day: 100, score: Math.round(d100Score), recorded: true }];
  }

  let power = 1.0;
  if (typeof accelRatio === "number" && Number.isFinite(accelRatio) && accelRatio > 0) {
    if (accelRatio > 1) {
      power = Math.min(3.0, Math.max(1.0, 1 + Math.log(accelRatio)));
    } else if (accelRatio < 1) {
      power = Math.max(0.45, Math.min(1.0, 1 + 0.5 * Math.log(accelRatio)));
    }
  } else if (regime === "accelerating") {
    power = 1.8;
  } else if (regime === "decelerating" || regime === "stalled") {
    power = 0.55;
  } else if (regime === "reversal") {
    power = 0.6;
  }

  const pts: TrajectoryPoint[] = [{ day: 100, score: Math.round(d100Score), recorded: true }];
  const span = lastDay - 100;
  const step = span <= 60 ? 5 : 10;

  for (let d = 100 + step; d < lastDay; d += step) {
    const t = (d - 100) / span;
    const score = Math.round(d100Score + (lastScore - d100Score) * Math.pow(t, power));
    pts.push({ day: d, score, recorded: false });
  }

  pts.push({ day: lastDay, score: Math.round(lastScore), recorded: true });
  return pts;
}

/** Compute Act II score doubling milestones (`2x, 4x, 8x, ...`) against Day 100 score. */
export function computeAct2Doublings(
  act2Points: readonly TrajectoryPoint[],
  d100Score: number,
): ScoreDoublingMilestone[] {
  if (!(d100Score > 0) || act2Points.length < 2) return [];
  const out: ScoreDoublingMilestone[] = [];
  let factor = 2;
  for (const pt of act2Points) {
    if (pt.day <= 100 || !pt.recorded) continue;
    while (pt.score >= d100Score * factor) {
      out.push({ factor, day: pt.day, score: pt.score });
      factor *= 2;
      if (factor > 1024) return out;
    }
  }
  return out;
}

/** Sample a run's score on an exact or bracketed day without extrapolating outside recorded bounds. */
export function sampleScoreAtDay(
  points: readonly TrajectoryPoint[],
  day: number,
): { score: number; recorded: boolean } | null {
  if (points.length === 0) return null;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  if (day < first.day || day > last.day) return null;

  let lo = 0;
  let hi = points.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = points[mid]!;
    if (p.day === day) return { score: p.score, recorded: p.recorded };
    if (p.day < day) lo = mid + 1;
    else hi = mid - 1;
  }

  const left = points[hi];
  const right = points[lo];
  if (!left || !right || right.day === left.day) return null;
  const t = (day - left.day) / (right.day - left.day);
  return {
    score: Math.round(left.score + (right.score - left.score) * t),
    recorded: false,
  };
}

/**
 * Pure crossover detector across any two chronological score trajectories.
 * Finds every exact sign flip where one civilization overtakes the other, computing
 * both the first integer overtake day and the linearly interpolated crossing day.
 */
export function detectCrossovers(
  pointsA: readonly TrajectoryPoint[],
  pointsB: readonly TrajectoryPoint[],
  runIdA: string,
  runIdB: string,
): TrajectoryCrossover[] {
  if (pointsA.length === 0 || pointsB.length === 0) return [];

  const minShared = Math.max(pointsA[0]!.day, pointsB[0]!.day);
  const maxShared = Math.min(pointsA[pointsA.length - 1]!.day, pointsB[pointsB.length - 1]!.day);
  if (maxShared <= minShared) return [];

  const daySet = new Set<number>();
  for (const p of pointsA) {
    if (p.day >= minShared && p.day <= maxShared) daySet.add(p.day);
  }
  for (const p of pointsB) {
    if (p.day >= minShared && p.day <= maxShared) daySet.add(p.day);
  }
  const sharedDays = [...daySet].sort((a, b) => a - b);

  const crossovers: TrajectoryCrossover[] = [];
  let prevDay: number | null = null;
  let prevScoreA = 0;
  let prevScoreB = 0;
  let prevDiff = 0;
  let prevRecorded = true;

  for (const day of sharedDays) {
    const sa = sampleScoreAtDay(pointsA, day);
    const sb = sampleScoreAtDay(pointsB, day);
    if (!sa || !sb) continue;

    const diff = sa.score - sb.score;
    const bothRecorded = sa.recorded && sb.recorded;

    if (prevDay !== null && prevDiff !== 0 && diff !== 0 && Math.sign(prevDiff) !== Math.sign(diff)) {
      const denom = Math.abs(prevDiff) + Math.abs(diff);
      const frac = denom > 0 ? Math.abs(prevDiff) / denom : 0.5;
      const exactDay = roundTo(prevDay + (day - prevDay) * frac, 2);
      const isEstimated = !(bothRecorded && prevRecorded);
      // For dense daily series (step = 1), `day` is the exact first recorded overtake day.
      // For sparse illustrative envelopes, snap to the nearest integer crossing day.
      const reportDay = isEstimated && day - prevDay > 1 ? Math.ceil(exactDay) : day;
      const reportSampleA = reportDay === day ? sa : (sampleScoreAtDay(pointsA, reportDay) ?? sa);
      const reportSampleB = reportDay === day ? sb : (sampleScoreAtDay(pointsB, reportDay) ?? sb);

      const leaderBefore: "A" | "B" = prevDiff > 0 ? "A" : "B";
      const leaderAfter: "A" | "B" = diff > 0 ? "A" : "B";

      crossovers.push({
        day: reportDay,
        exactDay,
        era: reportDay <= 100 ? "act1" : "act2",
        leaderBefore,
        leaderAfter,
        overtakingSide: leaderAfter,
        overtakingRunId: leaderAfter === "A" ? runIdA : runIdB,
        overtakenRunId: leaderAfter === "A" ? runIdB : runIdA,
        prevDay,
        prevScoreA,
        prevScoreB,
        scoreA: reportSampleA.score,
        scoreB: reportSampleB.score,
        marginAfter: Math.abs(reportSampleA.score - reportSampleB.score),
        isEstimated,
      });
    }

    if (diff !== 0) {
      prevDay = day;
      prevScoreA = sa.score;
      prevScoreB = sb.score;
      prevDiff = diff;
      prevRecorded = bothRecorded;
    }
  }

  return crossovers;
}

/**
 * Pure Act II reversal detector: finds a genuine peak followed by sustained decline
 * (e.g. `neon-solo-01-b` peaking at Day 129 = 256,769 and dropping to Day 139 = 246,836).
 */
export function detectReversal(
  side: "A" | "B",
  runId: string,
  act2Points: readonly TrajectoryPoint[],
  regime: AfterlifeRegime,
  stallVerified: boolean,
): TrajectoryReversalEvent | null {
  const recordedDaily = act2Points.filter((p) => p.recorded);
  const hasDenseDaily =
    recordedDaily.length >= 11 &&
    recordedDaily[recordedDaily.length - 1]!.day - recordedDaily[0]!.day === recordedDaily.length - 1;

  if (hasDenseDaily) {
    let peakIdx = 0;
    for (let i = 1; i < recordedDaily.length; i++) {
      if (recordedDaily[i]!.score >= recordedDaily[peakIdx]!.score) {
        peakIdx = i;
      }
    }
    const peak = recordedDaily[peakIdx]!;
    const end = recordedDaily[recordedDaily.length - 1]!;

    if (peakIdx < recordedDaily.length - 1 && end.score < peak.score) {
      let consecutiveDeclineDays = 0;
      for (let i = recordedDaily.length - 1; i > 0; i--) {
        if (recordedDaily[i]!.score < recordedDaily[i - 1]!.score) {
          consecutiveDeclineDays++;
        } else {
          break;
        }
      }
      const dropAbs = peak.score - end.score;
      const dropPct = peak.score > 0 ? roundTo(dropAbs / peak.score, 4) : 0;
      const declineStartDay = recordedDaily[peakIdx + 1]!.day;

      if (regime === "reversal" || (consecutiveDeclineDays >= 3 && dropPct >= 0.005)) {
        return {
          side,
          runId,
          peakDay: peak.day,
          peakScore: peak.score,
          declineStartDay,
          endDay: end.day,
          endScore: end.score,
          dropAbs,
          dropPct,
          consecutiveDeclineDays,
          stallVerified,
          isEstimated: false,
        };
      }
    }
  }

  // Fallback for snapshot-only reversal runs where interior peak isn't packed
  if (regime === "reversal" && act2Points.length >= 2) {
    const end = act2Points[act2Points.length - 1]!;
    const peakDay = Math.max(100, end.day - 10);
    const estPeak = sampleScoreAtDay(act2Points, peakDay)?.score ?? end.score;
    const dropAbs = Math.max(0, estPeak - end.score);
    return {
      side,
      runId,
      peakDay,
      peakScore: estPeak,
      declineStartDay: Math.min(end.day, peakDay + 1),
      endDay: end.day,
      endScore: end.score,
      dropAbs,
      dropPct: estPeak > 0 ? roundTo(dropAbs / estPeak, 4) : 0,
      consecutiveDeclineDays: Math.max(0, end.day - peakDay),
      stallVerified,
      isEstimated: true,
    };
  }

  return null;
}

/**
 * Pure Act II verified stall detector matching `classifyAfterlifeSeries` (`tools/machine_only.py`):
 * detects the exact 10-day `<0.1%/day` terminal early-stop window (e.g. `neon-castle-n3-01` Day 163).
 */
export function detectStall(
  side: "A" | "B",
  runId: string,
  act2Points: readonly TrajectoryPoint[],
  d100Score: number,
  regime: AfterlifeRegime,
  stallVerified: boolean,
): TrajectoryStallEvent | null {
  if (!(d100Score > 0) || act2Points.length < 2) return null;

  const recordedDaily = act2Points.filter((p) => p.recorded);
  const last = recordedDaily[recordedDaily.length - 1]!;
  if (last.day >= 400) return null;

  const hasDenseDaily =
    recordedDaily.length >= 11 &&
    last.day - recordedDaily[0]!.day === recordedDaily.length - 1;

  if (hasDenseDaily) {
    let flatStreak = 0;
    let firstStallDay: number | null = null;
    for (let i = 1; i < recordedDaily.length; i++) {
      const prev = recordedDaily[i - 1]!;
      const cur = recordedDaily[i]!;
      flatStreak = prev.score > 0 && cur.score < prev.score * 1.001 ? flatStreak + 1 : 0;
      if (flatStreak >= 10 && firstStallDay === null) {
        firstStallDay = cur.day;
      }
    }
    const verified = firstStallDay === last.day;
    if (verified || stallVerified || regime === "stalled" || regime === "reversal") {
      const tenDaysBack = recordedDaily[recordedDaily.length - 11]!;
      const isReversal = last.score < tenDaysBack.score || regime === "reversal";
      return {
        side,
        runId,
        stallStartDay: last.day - 9,
        stallDay: last.day,
        stallScore: last.score,
        multipleAtStall: roundTo(last.score / d100Score, 2),
        flatStreakDays: Math.max(10, flatStreak),
        isReversal,
        stallVerified: verified || stallVerified,
      };
    }
  }

  if (stallVerified || regime === "stalled" || regime === "reversal") {
    return {
      side,
      runId,
      stallStartDay: Math.max(101, last.day - 9),
      stallDay: last.day,
      stallScore: last.score,
      multipleAtStall: roundTo(last.score / d100Score, 2),
      flatStreakDays: 10,
      isReversal: regime === "reversal",
      stallVerified: stallVerified || regime === "stalled" || regime === "reversal",
    };
  }

  return null;
}

function buildRunSummary(raw: DiffCorpusRunLike): DiffRunSummary | null {
  const runId = (raw.name ?? "").trim();
  const rawModel = (raw.raw_model ?? raw.model ?? "").trim();
  const agents = typeof raw.n === "number" && Number.isFinite(raw.n) && raw.n > 0 ? raw.n : 0;
  const day100Score = typeof raw.score === "number" && Number.isFinite(raw.score) ? Math.round(raw.score) : 0;
  if (!runId || !rawModel || agents <= 0 || day100Score <= 0) return null;

  const brand = resolveModelBrand(rawModel, runId);
  const framing = normalizeFraming(raw.prompt_framing);
  const seed = normalizeSeed(raw.seed);
  const computeSurplus =
    typeof raw.compute_surplus === "number" && Number.isFinite(raw.compute_surplus)
      ? raw.compute_surplus
      : null;

  const curated = CURATED_ARCHIVE_SERIES[runId];
  const af = raw.afterlife;
  const hasAct2 = Boolean(
    af &&
      typeof af.d100Score === "number" &&
      af.d100Score > 0 &&
      typeof af.lastScore === "number" &&
      Number.isFinite(af.lastScore),
  );

  // Build Act I points (recorded daily for curated runs, exact Day 100 anchor otherwise)
  const act1Points: TrajectoryPoint[] = curated
    ? curated.act1.map((score, idx) => ({ day: idx + 1, score, recorded: true }))
    : [{ day: 100, score: day100Score, recorded: true }];

  // Build Act II points (prefer supplied full daily corpus series -> curated daily -> endpoint envelope)
  let act2Points: TrajectoryPoint[] = [];
  let provenance: DiffSeriesProvenance;
  let act2LastDay = 100;
  let act2LastScore = day100Score;
  let act2Regime: AfterlifeRegime = "none";
  let act2Multiple: number | null = null;
  let act2AccelRatio: number | null = null;
  let stallVerified = false;

  if (hasAct2 && af) {
    act2Regime = normalizeRegime(af.regime);
    act2LastDay =
      typeof af.lastDay === "number" && Number.isFinite(af.lastDay)
        ? Math.round(af.lastDay)
        : typeof af.to === "number" && Number.isFinite(af.to)
          ? Math.round(af.to)
          : 400;
    act2LastScore = Math.round(af.lastScore!);
    act2Multiple = roundTo(act2LastScore / af.d100Score!, 2);
    act2AccelRatio =
      typeof af.accelRatio === "number" && Number.isFinite(af.accelRatio)
        ? roundTo(af.accelRatio, 3)
        : null;
    stallVerified = Boolean(af.stallVerified);

    if (Array.isArray(af.series) && af.series.length >= 2) {
      act2Points = [...af.series]
        .filter(([d, s]) => Number.isFinite(d) && Number.isFinite(s))
        .sort((a, b) => a[0] - b[0])
        .map(([day, score]) => ({ day: Math.round(day), score: Math.round(score), recorded: true }));
      provenance = curated ? "recorded_full" : "recorded_act2";
    } else if (curated) {
      act2Points = curated.act2.map((score, idx) => ({ day: 100 + idx, score, recorded: true }));
      provenance = "recorded_full";
    } else {
      act2Points = buildIllustrativeAct2Envelope(
        af.d100Score!,
        act2LastScore,
        act2LastDay,
        act2AccelRatio,
        act2Regime,
      );
      provenance = "corpus_endpoints";
    }
  } else {
    act2Points = [{ day: 100, score: day100Score, recorded: true }];
    provenance = curated ? "recorded_full" : "act1_endpoint_only";
  }

  // Merge Act I + Act II seamlessly at Day 100 (single Day 100 anchor)
  const points: TrajectoryPoint[] = [
    ...act1Points.filter((p) => p.day < 100),
    ...act2Points,
  ];
  const doublings = hasAct2 ? computeAct2Doublings(act2Points, day100Score) : [];

  return {
    runId,
    modelKey: brand.modelName,
    modelShort: brand.modelShort,
    rawModelId: brand.rawModelId,
    labId: brand.labId,
    labName: brand.labName,
    labShort: brand.labShort,
    agents,
    seed,
    framing,
    day100Score,
    day100PerAgent: Math.round(day100Score / agents),
    computeSurplus,
    computeSurplusPerAgent: computeSurplus !== null ? roundTo(computeSurplus / agents, 1) : null,
    hasAct2,
    act2Regime,
    act2LastDay,
    act2LastScore,
    act2Multiple,
    act2AccelRatio,
    stallVerified,
    provenance,
    act1Points,
    act2Points,
    points,
    doublings,
  };
}

function buildDaySnapshot(
  day: number,
  runA: DiffRunSummary,
  runB: DiffRunSummary,
): DayComparisonSnapshot {
  const sa = sampleScoreAtDay(runA.points, day);
  const sb = sampleScoreAtDay(runB.points, day);
  const scoreA = sa?.score ?? runA.day100Score;
  const scoreB = sb?.score ?? runB.day100Score;
  const diffAB = scoreA - scoreB;
  const ratioAB = scoreB > 0 ? roundTo(scoreA / scoreB, 2) : null;
  const leader: "A" | "B" | "tie" = diffAB > 0 ? "A" : diffAB < 0 ? "B" : "tie";
  return {
    day,
    scoreA,
    scoreB,
    diffAB,
    ratioAB,
    leader,
    recorded: Boolean(sa?.recorded && sb?.recorded),
  };
}

function resolveCuratedPairId(runIdA: string, runIdB: string): CuratedDiffPairId | null {
  for (const pair of CURATED_DIFF_PAIRS) {
    if (
      (pair.runIdA === runIdA && pair.runIdB === runIdB) ||
      (pair.runIdA === runIdB && pair.runIdB === runIdA)
    ) {
      return pair.id;
    }
  }
  return null;
}

/**
 * List all diffable runs from the corpus snapshot (or supplied corpus document),
 * ordered with curated showcase cities surfaced neatly and then by Day 100 score descending.
 */
export function listDiffableRuns(
  corpus: DiffCorpusLike = { runs: CORPUS_RUN_SNAPSHOT },
): DiffableRunOption[] {
  const rawRuns = Array.isArray(corpus.runs) ? corpus.runs : [];
  const out: DiffableRunOption[] = [];

  for (const r of rawRuns) {
    const runId = (r.name ?? "").trim();
    const rawModel = (r.raw_model ?? r.model ?? "").trim();
    const agents = typeof r.n === "number" && Number.isFinite(r.n) ? r.n : 0;
    const score = typeof r.score === "number" && Number.isFinite(r.score) ? Math.round(r.score) : 0;
    if (!runId || !rawModel || agents <= 0 || score <= 0) continue;

    const brand = resolveModelBrand(rawModel, runId);
    const af = r.afterlife;
    const hasAct2 = Boolean(af && typeof af.d100Score === "number" && af.d100Score > 0 && typeof af.lastScore === "number");
    const act2Multiple = hasAct2 && af ? roundTo(af.lastScore! / af.d100Score!, 2) : null;
    const act2LastDay =
      hasAct2 && af
        ? typeof af.lastDay === "number"
          ? af.lastDay
          : typeof af.to === "number"
            ? af.to
            : 400
        : 100;

    out.push({
      runId,
      modelKey: brand.modelName,
      modelShort: brand.modelShort,
      labId: brand.labId,
      labShort: brand.labShort,
      agents,
      seed: normalizeSeed(r.seed),
      framing: normalizeFraming(r.prompt_framing),
      day100Score: score,
      hasAct2,
      act2Regime: hasAct2 && af ? normalizeRegime(af.regime) : "none",
      act2Multiple,
      act2LastDay,
      isCurated: Object.prototype.hasOwnProperty.call(CURATED_ARCHIVE_SERIES, runId),
    });
  }

  out.sort(
    (a, b) =>
      Number(b.isCurated) - Number(a.isCurated) ||
      b.day100Score - a.day100Score ||
      a.runId.localeCompare(b.runId),
  );
  return out;
}

/**
 * Pure side-by-side trajectory crossover & divergence analyzer over any 2 runs in the corpus.
 */
export function analyzeRunDiff(
  runIdA: string,
  runIdB: string,
  options?: AnalyzeRunDiffOptions,
): RunDiffAnalysis | null {
  const sourceRuns =
    options?.corpus && Array.isArray(options.corpus.runs) && options.corpus.runs.length > 0
      ? options.corpus.runs
      : CORPUS_RUN_SNAPSHOT;

  const idA = runIdA.trim();
  const idB = runIdB.trim();
  if (!idA || !idB) return null;

  const rawA = sourceRuns.find((r) => (r.name ?? "").trim() === idA);
  const rawB = sourceRuns.find((r) => (r.name ?? "").trim() === idB);
  if (!rawA || !rawB) return null;

  const runA = buildRunSummary(rawA);
  const runB = buildRunSummary(rawB);
  if (!runA || !runB) return null;

  const crossovers = detectCrossovers(runA.points, runB.points, runA.runId, runB.runId);
  const act1Crossovers = crossovers.filter((c) => c.era === "act1");
  const act2Crossovers = crossovers.filter((c) => c.era === "act2");
  const primaryCrossover =
    act2Crossovers[0] ?? (act1Crossovers.length > 0 ? act1Crossovers[act1Crossovers.length - 1]! : null);

  const reversals: TrajectoryReversalEvent[] = [];
  const revA = detectReversal("A", runA.runId, runA.act2Points, runA.act2Regime, runA.stallVerified);
  if (revA) reversals.push(revA);
  const revB = detectReversal("B", runB.runId, runB.act2Points, runB.act2Regime, runB.stallVerified);
  if (revB) reversals.push(revB);

  const stalls: TrajectoryStallEvent[] = [];
  const stallA = detectStall("A", runA.runId, runA.act2Points, runA.day100Score, runA.act2Regime, runA.stallVerified);
  if (stallA) stalls.push(stallA);
  const stallB = detectStall("B", runB.runId, runB.act2Points, runB.day100Score, runB.act2Regime, runB.stallVerified);
  if (stallB) stalls.push(stallB);

  const day100 = buildDaySnapshot(100, runA, runB);
  const maxSharedDay = Math.min(runA.act2LastDay, runB.act2LastDay);
  const sharedEndDay = buildDaySnapshot(maxSharedDay, runA, runB);

  const endScoreA = runA.act2LastScore;
  const endScoreB = runB.act2LastScore;
  const terminalDiff = endScoreA - endScoreB;
  const terminalRatio = endScoreB > 0 ? roundTo(endScoreA / endScoreB, 2) : null;
  const multipleRatioAB =
    runA.act2Multiple !== null && runB.act2Multiple !== null && runB.act2Multiple > 0
      ? roundTo(runA.act2Multiple / runB.act2Multiple, 2)
      : null;
  const minEnd = Math.min(endScoreA, endScoreB);
  const maxEnd = Math.max(endScoreA, endScoreB);
  const divergenceFactor = minEnd > 0 ? roundTo(maxEnd / minEnd, 2) : null;

  const hasRecordedAct1 = runA.provenance === "recorded_full" && runB.provenance === "recorded_full";
  const hasRecordedAct2Daily =
    (runA.provenance === "recorded_full" || runA.provenance === "recorded_act2") &&
    (runB.provenance === "recorded_full" || runB.provenance === "recorded_act2");
  const usesIllustrativeEnvelope =
    runA.provenance === "corpus_endpoints" || runB.provenance === "corpus_endpoints";

  const minDay = hasRecordedAct1 ? 1 : Math.min(runA.points[0]!.day, runB.points[0]!.day);
  const maxDay = Math.max(100, runA.act2LastDay, runB.act2LastDay);

  let provenanceNote: string;
  if (hasRecordedAct1) {
    provenanceNote =
      "Recorded daily archive series (Act I Days 1 to 100 + Act II Days 100 to 400). City geometry stays as built on Day 100; Act II records score only.";
  } else if (hasRecordedAct2Daily) {
    provenanceNote =
      "Recorded Day 100 anchor and daily Act II series from the 199-world corpus. City geometry stays as built on Day 100; Act II records score only.";
  } else if (usesIllustrativeEnvelope) {
    provenanceNote =
      "Day 100 and final Act II endpoints are recorded from the 199-world corpus snapshot; interior Act II path is an illustrative regime curve.";
  } else {
    provenanceNote =
      "Recorded Day 100 endpoints only (no Act II continuation recorded for either city).";
  }

  // Assemble clickable milestone markers in chronological order
  const markers: TrajectoryMarker[] = [
    {
      id: "day-100-quiet",
      kind: "quiet",
      day: 100,
      label: "Day 100 · Minds go quiet",
      shortLabel: "D100 quiet",
      detail: `Day 100 shutdown: ${runA.runId} ${formatDiffScore(day100.scoreA)} vs ${runB.runId} ${formatDiffScore(day100.scoreB)}`,
      scoreA: day100.scoreA,
      scoreB: day100.scoreB,
      isEstimated: false,
    },
  ];

  if (primaryCrossover) {
    const verb = primaryCrossover.isEstimated ? "est. crossover" : "overtake";
    markers.push({
      id: `crossover-d${primaryCrossover.day}`,
      kind: "crossover",
      day: primaryCrossover.day,
      label: `Day ${primaryCrossover.day} · ${primaryCrossover.overtakingRunId} ${verb}`,
      shortLabel: `D${primaryCrossover.day} overtake`,
      detail: `Day ${primaryCrossover.day}: ${runA.runId} ${formatDiffScore(primaryCrossover.scoreA)} vs ${runB.runId} ${formatDiffScore(primaryCrossover.scoreB)}`,
      side: primaryCrossover.overtakingSide,
      scoreA: primaryCrossover.scoreA,
      scoreB: primaryCrossover.scoreB,
      isEstimated: primaryCrossover.isEstimated,
    });
  }

  for (const rev of reversals) {
    const scoreA = sampleScoreAtDay(runA.points, rev.peakDay)?.score ?? null;
    const scoreB = sampleScoreAtDay(runB.points, rev.peakDay)?.score ?? null;
    markers.push({
      id: `reversal-peak-${rev.side}-d${rev.peakDay}`,
      kind: "reversal_peak",
      day: rev.peakDay,
      label: `Day ${rev.peakDay} · ${rev.runId} peak before reversal`,
      shortLabel: `D${rev.peakDay} peak`,
      detail: `${rev.runId} peaks at ${formatDiffScore(rev.peakScore)} on Day ${rev.peakDay}, then declines to ${formatDiffScore(rev.endScore)} by Day ${rev.endDay}`,
      side: rev.side,
      scoreA,
      scoreB,
      isEstimated: rev.isEstimated,
    });

    const stopScoreA = sampleScoreAtDay(runA.points, rev.endDay)?.score ?? null;
    const stopScoreB = sampleScoreAtDay(runB.points, rev.endDay)?.score ?? null;
    markers.push({
      id: `reversal-stop-${rev.side}-d${rev.endDay}`,
      kind: "reversal_stop",
      day: rev.endDay,
      label: `Day ${rev.endDay} · ${rev.runId} reversal stop`,
      shortLabel: `D${rev.endDay} reversal`,
      detail: `${rev.runId} stops at ${formatDiffScore(rev.endScore)} on Day ${rev.endDay} (-${(rev.dropPct * 100).toFixed(1)}% from Day ${rev.peakDay} peak)`,
      side: rev.side,
      scoreA: stopScoreA,
      scoreB: stopScoreB,
      isEstimated: rev.isEstimated,
    });
  }

  for (const st of stalls) {
    // Avoid duplicate stop marker when already emitted as reversal_stop
    if (st.isReversal && reversals.some((r) => r.side === st.side && r.endDay === st.stallDay)) {
      continue;
    }
    const scoreA = sampleScoreAtDay(runA.points, st.stallDay)?.score ?? null;
    const scoreB = sampleScoreAtDay(runB.points, st.stallDay)?.score ?? null;
    markers.push({
      id: `stall-${st.side}-d${st.stallDay}`,
      kind: "stall",
      day: st.stallDay,
      label: `Day ${st.stallDay} · ${st.runId} verified stall (${formatDiffMultiple(st.multipleAtStall)})`,
      shortLabel: `D${st.stallDay} stall`,
      detail: `${st.runId} stalls at ${formatDiffScore(st.stallScore)} (${formatDiffMultiple(st.multipleAtStall)}) after ${st.flatStreakDays} days <0.1%/day`,
      side: st.side,
      scoreA,
      scoreB,
      isEstimated: false,
    });
  }

  markers.sort((a, b) => a.day - b.day);

  // Pick the primary "Step inside" target day and button label
  let recommendedStepDay = 100;
  let recommendedStepLabel = "Step inside Day 100";
  if (act2Crossovers.length > 0) {
    recommendedStepDay = act2Crossovers[0]!.day;
    recommendedStepLabel = "Step inside crossover day";
  } else if (stalls.length > 0) {
    recommendedStepDay = stalls[0]!.stallDay;
    recommendedStepLabel = "Step inside stall day";
  } else if (reversals.length > 0) {
    recommendedStepDay = reversals[0]!.peakDay;
    recommendedStepLabel = "Step inside reversal day";
  } else if (primaryCrossover) {
    recommendedStepDay = primaryCrossover.day;
    recommendedStepLabel = "Step inside crossover day";
  } else if (maxDay > 100) {
    recommendedStepDay = maxSharedDay;
    recommendedStepLabel = `Step inside Day ${maxSharedDay}`;
  }

  const leadFlippedInAct2 =
    act2Crossovers.length > 0 ||
    (day100.leader !== "tie" &&
      sharedEndDay.leader !== "tie" &&
      day100.leader !== sharedEndDay.leader);

  return {
    curatedPairId: resolveCuratedPairId(runA.runId, runB.runId),
    runA,
    runB,
    sameModel: runA.modelKey === runB.modelKey,
    sameTeamSize: runA.agents === runB.agents,
    sameSeed: runA.seed === runB.seed && runA.seed !== "n/a",
    sameFraming: runA.framing === runB.framing,
    isSiblingPair: runA.modelKey === runB.modelKey && runA.agents === runB.agents,
    minDay,
    maxDay,
    hasRecordedAct1,
    hasRecordedAct2Daily,
    usesIllustrativeEnvelope,
    provenanceNote,
    day100,
    sharedEndDay,
    terminal: {
      endDayA: runA.act2LastDay,
      endDayB: runB.act2LastDay,
      endScoreA,
      endScoreB,
      diffAB: terminalDiff,
      ratioAB: terminalRatio,
      multipleRatioAB,
      leader: terminalDiff > 0 ? "A" : terminalDiff < 0 ? "B" : "tie",
      divergenceFactor,
    },
    act1Crossovers,
    act2Crossovers,
    crossovers,
    primaryCrossover,
    leadFlippedInAct2,
    reversals,
    stalls,
    markers,
    recommendedStepDay,
    recommendedStepLabel,
  };
}
