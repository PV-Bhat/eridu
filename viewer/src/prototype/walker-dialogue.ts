/**
 * Caesar III / IV Clickable Walker, Cart & Ship Dialogue Engine (Option B + Helium Governor Pass).
 *
 * Tone: warm, grounded Caesar III civic charm + subtle autonomous-city subtext
 * ("Governor", "charters", "standing orders", "guildmasters", "councils", "ledgers"
 * — ZERO modern tech jargon like AI/LLM/prompt/API).
 *
 * - Single source of truth for display names (`WORLD_NAMES`).
 * - Single source of truth for voice lines (`DIALOGUE_VOICE_CATALOG`) ready for
 *   direct Gemini TTS batch export into `viewer/public/audio/voices/<voiceKey>.mp3`.
 * - Every spoken line is 1–2 short sentences (3–5s spoken) with zero em/en dashes.
 * - Runtime quotes interpolate real Governor seats into clickable colored pills
 *   (`governorA`, `governorB`, `segments`) plus 1-click `phenomenonAction` metadata.
 */

import type { AgentDistrictData, ResearchDayFrame } from "./types";
import { getAgentColorIdentity } from "./agent-palette";
import { highestUnlockedWonderKey } from "./ui/achievements/milestones";

export const WORLD_NAMES = {
  storage: {
    granary: "Granary",
    warehouse: "Warehouse",
    house: "House",
    villa: "Villa",
    grandMansion: "Grand Mansion",
    guildHall: "Guild Hall",
    citadel: "Citadel",
    harbor: "Harbor",
    fishMarket: "Fish Market",
    bakery: "Bakery",
    kiln: "Kiln",
    weavery: "Weavery",
    joinery: "Joinery",
    winery: "Winery",
    farm: "Farm",
    lumberYard: "Lumber Yard",
    clayPit: "Clay Pit",
    flaxField: "Flax Field",
    // Compatibility aliases
    greatHouse: "Villa",
    houses: "House",
  },
  walkers: {
    patrician: "Patrician",
    porter: "Porter",
    merchant: "Merchant",
    artisan: "Artisan",
    farmer: "Farmer",
    guard: "Guard",
    courier: "Courier",
    caretaker: "Caretaker",
    citizen: "Citizen",
    // Monument Specialist Walkers & Charioteer (Track 1 / Set E R2)
    priest: "Priest",
    actor: "Actor",
    gladiator: "Gladiator",
    bathAttendant: "Bath Attendant",
    senator: "Senator",
    seaCaptain: "Sea Captain",
    charioteer: "Charioteer",
  },
  vehicles: {
    handcart: "Handcart",
    oxCart: "Ox Cart",
    wagon: "Wagon",
    convoy: "Trade Convoy",
    caravan: "Imperial Caravan",
  },
  ships: {
    fishing_boat: "Fishing Boat",
    grain_ship: "Grain Ship",
    wine_galley: "Trade Ship",
    imperial_flagship: "Imperial Flagship",
  },
  wonders: {
    bridgeheadArch: "Triumphal Arch",
    monumentTemple: "Marble Temple",
    monumentTheatre: "Roman Theatre",
    aqueduct: "Aqueduct",
    wonderImperialBaths: "Imperial Baths",
    wonderColosseum: "Colosseum",
    wonderPalatineForum: "Palatine Forum",
    cityWalls: "City Walls",
    wonderGrandPortus: "Grand Port",
    wonderCircusMaximus: "Hippodrome",
  },
  houseTiers: [
    "Cottage",
    "Brick House",
    "Townhouse",
    "Merchant House",
    "Courtyard House",
    "Insula",
    "Grand Apartment",
    "Arcade House",
    "Noble House",
    "Villa",
    "Mansion",
    "Grand Mansion",
  ],
} as const;

export const ROMAN_CITIZEN_NAMES: readonly string[] = [
  "Lidia Sempronius",
  "Tiberius Iunius",
  "Marcus Cassius",
  "Julia Antonia",
  "Quintus Valerius",
  "Aurelia Fabia",
  "Lucius Cornelius",
  "Flavia Octavia",
  "Gaius Petronius",
  "Claudia Sabina",
  "Publius Marcius",
  "Livia Terentia",
  "Servius Tullius",
  "Vibia Domitia",
  "Sextus Aemilius",
  "Cornelia Rufa",
  "Cnaeus Horatius",
  "Sabina Licinia",
  "Decimus Plinius",
  "Marcia Caecilia",
  "Titus Flamininus",
  "Drusilla Varia",
  "Manius Acilius",
  "Portia Catona",
  "Appius Claudius",
  "Fulvia Postuma",
  "Spurius Postumius",
  "Lucilla Serena",
];

export type LivingEntityKind = "walker" | "cart" | "ship";

export interface PickedLivingEntity {
  id: string;
  kind: LivingEntityKind;
  role: string;
  label: string;
  homeRole?: string;
  targetRole?: string;
  cargoGood?: string;
  agentSeat?: string;
  origin?: string;
  state?: string;
  tripId?: string | null;
  worldPos?: readonly [number, number, number];
}

export interface GovernorRef {
  seat: string;
  name: string;
  colorCss: string;
  awake: boolean;
}

export type DialogueSegment =
  | { type: "text"; text: string }
  | { type: "governor"; governor: GovernorRef };

export type PhenomenonActionKind = "policies" | "trade" | "signals" | "site";

export interface PhenomenonAction {
  kind: PhenomenonActionKind;
  label: string;
  seat?: string;
  tripId?: string | null;
  worldPos?: readonly [number, number, number];
}

export interface LivingDialogue {
  title: string;
  subtitle: string;
  quote: string;
  voiceKey: string;
  mood: "happy" | "steady" | "worried" | "quiet";
  citizenName: string;
  roleBadge: string;
  governorA?: GovernorRef | null;
  governorB?: GovernorRef | null;
  segments?: readonly DialogueSegment[];
  phenomenonAction?: PhenomenonAction | null;
}

export interface DialogueVoiceEntry {
  readonly voiceKey: string;
  readonly speakerRole: string;
  readonly bucket: string;
  readonly text: string;
  readonly style: string;
  readonly mood: LivingDialogue["mood"];
  readonly actionKind?: PhenomenonActionKind;
}

const E = (
  voiceKey: string,
  speakerRole: string,
  bucket: string,
  text: string,
  style: string,
  mood: LivingDialogue["mood"] = "steady",
  actionKind?: PhenomenonActionKind,
): DialogueVoiceEntry => ({ voiceKey, speakerRole, bucket, text, style, mood, actionKind });

const LINES = {
  // ---- 1. PATRICIAN (household, guests, accounts — Caesar III Best-of-3 Panel: Astra + Opus + Neon) ----
  patrician_happy: [
    E("patrician_happy_0", "Patrician", "Prosperous Villa", "The roof's paid for. I can have the courtyard paved now.", "calm, pleased", "happy", "site"),
    E("patrician_happy_1", "Patrician", "Prosperous Villa", "I'm off to see my steward about the accounts. The estate's had a good month.", "calm, conversational", "happy", "policies"),
    E("patrician_happy_2", "Patrician", "Prosperous Villa", "They've finally swept the street outside my house.", "dry, satisfied", "happy", "site"),
  ],
  patrician_wine: [
    E("patrician_wine_0", "Patrician", "Wine Shortage", "I've got six people coming to dinner and half a jar of wine.", "mildly annoyed, plain", "worried", "trade"),
    E("patrician_wine_1", "Patrician", "Wine Shortage", "My steward came back from the market without any wine again.", "dry, displeased", "worried", "trade"),
    E("patrician_wine_2", "Patrician", "Wine Shortage", "We're down to our last jar of wine, and nobody can say when more is coming.", "concerned, plain", "worried", "trade"),
  ],
  patrician_furniture: [
    E("patrician_furniture_0", "Patrician", "Furniture Shortage", "I ordered chairs from the joiner a month ago. Still nothing.", "dry, annoyed", "worried", "policies"),
    E("patrician_furniture_1", "Patrician", "Furniture Shortage", "We're a table short for dinner tonight. I'll have to borrow one.", "resigned, plain", "worried", "policies"),
    E("patrician_furniture_2", "Patrician", "Furniture Shortage", "I paid for six chairs last month. I'm still waiting for four.", "annoyed, plain", "worried", "policies"),
  ],
  patrician_early: [
    E("patrician_early_0", "Patrician", "Early Settlement", "The road past my house is still mud. I've asked about having it paved.", "even, practical", "steady", "site"),
    E("patrician_early_1", "Patrician", "Early Settlement", "We've bought the land. Now we need a mason.", "practical, calm", "steady", "site"),
  ],
  patrician_citadel: [
    E("patrician_citadel_0", "Patrician", "Citadel Upgrade", "I have a meeting up at the Citadel. It's a longer walk since they extended it.", "calm, conversational", "happy", "site"),
    E("patrician_citadel_1", "Patrician", "Citadel Upgrade", "The scaffolding's down at the Citadel. It blocked my view for months.", "dry, satisfied", "happy", "site"),
  ],

  // ---- 2. PORTER (loads, trips, sore back) ----
  porter_bread: [
    E("porter_bread_0", "Porter", "Bread", "Taking these loaves up to the granary before they go cold.", "plain, brisk", "steady", "trade"),
    E("porter_bread_1", "Porter", "Bread", "Third load of bread today. The bakers are ahead of us for once.", "plain, good-natured", "happy", "trade"),
  ],
  porter_grain: [
    E("porter_grain_0", "Porter", "Grain", "I've got wheat coming out of a hole in this sack.", "weary, plain", "steady", "trade"),
    E("porter_grain_1", "Porter", "Grain", "It was a good harvest. We'll be carrying sacks until dark.", "tired, matter-of-fact", "steady", "trade"),
  ],
  porter_bricks: [
    E("porter_bricks_0", "Porter", "Bricks", "The builders are waiting on this load before they can start the next wall.", "plain, busy", "steady", "trade"),
    E("porter_bricks_1", "Porter", "Bricks", "I've been carrying for the kiln all day. My back's had enough.", "tired, blunt", "steady", "trade"),
  ],
  porter_timber: [
    E("porter_timber_0", "Porter", "Timber", "I'll take this round the back. The front door's too narrow.", "practical, plain", "steady", "trade"),
    E("porter_timber_1", "Porter", "Timber", "Wood's not bad to carry when it's dry. Last week it was soaked through.", "plain, conversational", "steady", "trade"),
  ],
  porter_wine: [
    E("porter_wine_0", "Porter", "Wine", "I'm taking it slowly with the wine. If a jar breaks, it comes out of my pay.", "careful, dry", "steady", "trade"),
  ],
  porter_cloth: [
    E("porter_cloth_0", "Porter", "Cloth", "It's a light load today. I had bricks yesterday.", "relieved, plain", "happy", "trade"),
  ],
  porter_wit: [
    E("porter_wit_0", "Porter", "Heavy Load", "I've got two more trips after this one, then I'm done for the day.", "tired, plain", "steady", "site"),
    E("porter_wit_1", "Porter", "Heavy Load", "I used to take the steps. I go the long way round now.", "dry, weary", "steady", "site"),
    E("porter_wit_2", "Porter", "Heavy Load", "One of the other porters is sick, so I'm doing his deliveries as well.", "matter-of-fact", "steady", "policies"),
  ],

  // ---- 3. MERCHANT (stock, prices, customers) ----
  merchant_boom: [
    E("merchant_boom_0", "Merchant", "Trade Boom", "Sold the whole load before the carter had his ropes off.", "businesslike, pleased", "happy", "trade"),
    E("merchant_boom_1", "Merchant", "Trade Boom", "There are carts coming in all day. I've hardly sat down.", "busy, plain", "happy", "trade"),
    E("merchant_boom_2", "Merchant", "Trade Boom", "That's the second time today I've had to fetch change.", "pleased, conversational", "happy", "trade"),
  ],
  merchant_quiet: [
    E("merchant_quiet_0", "Merchant", "Quiet Market", "It's been slow. I've had four customers since I opened.", "dry, flat", "steady", "site"),
    E("merchant_quiet_1", "Merchant", "Quiet Market", "Plenty of people asking the price. Nobody's bought any yet.", "resigned, plain", "steady", "trade"),
  ],
  merchant_cross: [
    E("merchant_cross_0", "Merchant", "Cross-District Trade", "I trade my wine for bricks from the next district. It suits us both.", "businesslike, plain", "happy", "signals"),
    E("merchant_cross_1", "Merchant", "Cross-District Trade", "I buy in one district and sell in another. It's mostly walking.", "dry, plain", "happy", "signals"),
  ],

  // ---- 4. ARTISAN (shop-floor work) ----
  artisan_bakery: [
    E("artisan_bakery_0", "Artisan", "Bakery", "We're short two hands at the bakery today, and the second batch is already in.", "busy, plain", "happy", "trade"),
  ],
  artisan_kiln: [
    E("artisan_kiln_0", "Artisan", "Kiln", "The kiln's still too hot to unload. Been waiting since noon.", "patient, plain", "steady", "site"),
  ],
  artisan_weavery: [
    E("artisan_weavery_0", "Artisan", "Weavery", "A thread broke and I had to undo half a morning's work.", "weary, plain", "steady", "site"),
  ],
  artisan_joinery: [
    E("artisan_joinery_0", "Artisan", "Joinery", "I've just got the legs to fit and that table's done.", "focused, satisfied", "happy", "site"),
  ],
  artisan_winery: [
    E("artisan_winery_0", "Artisan", "Winery", "We're pressing grapes today. This lot won't be ready to drink for months.", "patient, plain", "happy", "trade"),
  ],

  // ---- 5. FARMER (fields, weather, storage) ----
  farmer_harvest: [
    E("farmer_harvest_0", "Farmer", "Harvest", "Another dry day and we'll have all the wheat in.", "calm, hopeful", "happy", "site"),
    E("farmer_harvest_1", "Farmer", "Harvest", "Been cutting grain since dawn. We have the lower strip left to clear.", "tired, steady", "happy", "trade"),
  ],
  farmer_granary: [
    E("farmer_granary_0", "Farmer", "Full Granary", "We filled the last bin at the granary this morning.", "satisfied, plain", "happy", "site"),
    E("farmer_granary_1", "Farmer", "Full Granary", "Got the last of the grain under cover just before it rained.", "relieved, plain", "happy", "trade"),
  ],
  farmer_early: [
    E("farmer_early_0", "Farmer", "Early Soil", "We're still clearing stones from the field nearest the river.", "plain, unhurried", "steady", "site"),
    E("farmer_early_1", "Farmer", "Early Soil", "The soil's good here by the river. Hope the builders leave the barley strip alone.", "dry, practical", "happy", "site"),
  ],

  // ---- 6. GUARD (shifts, gates, traffic) ----
  guard_quiet: [
    E("guard_quiet_0", "Guard", "Quiet Patrol", "Quiet shift on the north gate so far. Sore feet, nothing else to report.", "clipped, dry", "steady", "site"),
    E("guard_quiet_1", "Guard", "Quiet Patrol", "Just a loose donkey in the market this morning. Nothing else.", "flat, calm", "steady", "site"),
  ],
  guard_citadel: [
    E("guard_citadel_0", "Guard", "Citadel Pride", "I'm on the Citadel gate this week. It's mostly opening doors for officials.", "dry, matter-of-fact", "happy", "site"),
    E("guard_citadel_1", "Guard", "Citadel Pride", "Breaking in new boots on the Citadel steps. Long stretch until sunset.", "weary, clipped", "happy", "policies"),
  ],
  guard_wonder: [
    E("guard_wonder_0", "Guard", "Wonder Watch", "Half my shift is keeping sightseers out of the road so the carts can pass.", "dry, matter-of-fact", "happy", "site"),
    E("guard_wonder_1", "Guard", "Wonder Watch", "They've got me guarding the monument. People mostly ask me for directions.", "dry, understated", "happy", "site"),
  ],

  // ---- 7. COURIER (letters and rounds) ----
  courier_dispatch: [
    E("courier_dispatch_0", "Courier", "Dispatch", "I've got a letter for the harbor master. He needs it before the tide turns.", "brisk, plain", "steady", "signals"),
    E("courier_dispatch_1", "Courier", "Dispatch", "I have three more of these to deliver before dark.", "hurried, plain", "steady", "signals"),
  ],
  courier_charters: [
    E("courier_charters_0", "Courier", "Standing Charters", "Not much to carry today. Most of the work runs on standing charters now.", "easy, matter-of-fact", "quiet", "policies"),
    E("courier_charters_1", "Courier", "Standing Charters", "The carters keep their orders now. Saves me a trip every morning.", "relieved, plain", "steady", "policies"),
  ],

  // ---- 8. CARETAKER (lamps, sweeping, locking up) ----
  caretaker_dusk: [
    E("caretaker_dusk_0", "Caretaker", "Dusk & Night", "I'm lighting the lamps on this street, then I'll do the next one.", "quiet, plain", "quiet", "site"),
    E("caretaker_dusk_1", "Caretaker", "Dusk & Night", "I swept these steps an hour ago and they need doing again.", "quiet, resigned", "quiet", "site"),
  ],
  caretaker_sleep: [
    E("caretaker_sleep_0", "Caretaker", "All Agents Sleeping", "There's been no word from the council halls in weeks. I still do the lamps every night.", "quiet, plain", "quiet", "policies"),
    E("caretaker_sleep_1", "Caretaker", "All Agents Sleeping", "Nobody's been in the forum since I swept it.", "soft, plain", "quiet", "policies"),
    E("caretaker_sleep_2", "Caretaker", "All Agents Sleeping", "The council halls are all shut. I check the locks and move on.", "quiet, matter-of-fact", "quiet", "site"),
  ],

  // ---- 9. CITIZEN (errands, work, family) ----
  citizen_small: [
    E("citizen_small_0", "Citizen", "Early Settlement", "I'm helping my brother put a roof on his house.", "casual, plain", "happy", "site"),
    E("citizen_small_1", "Citizen", "Early Settlement", "We moved in last week. I'm still looking for work.", "plain, conversational", "happy", "site"),
    E("citizen_small_2", "Citizen", "Early Settlement", "I'm off to the well. It's a fair walk from our house.", "plain, everyday", "happy", "site"),
  ],
  citizen_town: [
    E("citizen_town_0", "Citizen", "Growing Town", "They're building more houses on our street. The hammering starts at dawn.", "plain, slightly tired", "happy", "site"),
    E("citizen_town_1", "Citizen", "Growing Town", "My sister's got a stall of her own in the market now.", "warm, plain", "happy", "trade"),
    E("citizen_town_2", "Citizen", "Growing Town", "They need another pair of hands at the bakery. I'm going to ask about it.", "plain, hopeful", "happy", "site"),
  ],
  citizen_port: [
    E("citizen_port_0", "Citizen", "Prospering Port", "I earn more unloading ships than I did on the farm.", "plain, pleased", "happy", "trade"),
    E("citizen_port_1", "Citizen", "Prospering Port", "The harbor road's full of wagons. I'm going the long way round.", "plain, in passing", "happy", "site"),
  ],
  citizen_metropolis: [
    E("citizen_metropolis_0", "Citizen", "Imperial Metropolis", "I went out for fish and had to wait half the morning.", "plain, mildly annoyed", "happy", "site"),
    E("citizen_metropolis_1", "Citizen", "Imperial Metropolis", "The rent's gone up on our building again. We may have to move further out.", "plain, resigned", "happy", "site"),
    E("citizen_metropolis_2", "Citizen", "Imperial Metropolis", "It takes me an hour to walk to work now. It used to be ten minutes.", "dry, conversational", "happy", "site"),
  ],

  // ---- 10. SIMULATION HOOKS (Solo vs Republic, Standing Charters, All-Agents-Sleeping) ----
  solo_run: [
    E("solo_run_0", "Citizen", "Solo Master", "There's only one Governor here, so at least we know whose orders to follow.", "plain, conversational", "steady", "policies"),
    E("solo_run_1", "Patrician", "Solo Master", "There's only one Governor to consult about the new road, so it didn't take long.", "even, practical", "steady", "site"),
    E("solo_run_2", "Merchant", "Solo Master", "One Governor sets the tolls for the whole river. Prices don't move much.", "businesslike, even", "steady", "policies"),
  ],
  republic_run: [
    E("republic_run_0", "Citizen", "Republic of Houses", "Every district has its own Governor. I can never remember who runs which street.", "plain, conversational", "happy", "signals"),
    E("republic_run_1", "Patrician", "Republic of Houses", "Two of the Governors want the same plot. Nobody can build on it until they agree.", "dry, even", "happy", "signals"),
    E("republic_run_2", "Merchant", "Republic of Houses", "With this many houses buying, I can usually get my asking price.", "businesslike, pleased", "happy", "site"),
  ],
  charters_auto: [
    E("charters_auto_0", "Citizen", "Standing Charters", "The bakery works from a standing charter now. Bread's ready at the same time every morning.", "plain, conversational", "happy", "policies"),
    E("charters_auto_1", "Porter", "Standing Charters", "The day's orders are on the board by sunrise. Saves a lot of waiting around.", "plain, satisfied", "steady", "policies"),
    E("charters_auto_2", "Merchant", "Standing Charters", "Deliveries come on a fixed day now that there's a charter for it.", "businesslike, even", "steady", "policies"),
  ],
  autopilot_walker: [
    E("autopilot_walker_0", "Citizen", "All Agents Sleeping", "We haven't had a new order in weeks. Everyone's just carrying on as before.", "quiet, matter-of-fact", "quiet", "policies"),
    E("autopilot_walker_1", "Citizen", "All Agents Sleeping", "Nothing new on the notice board today. I went to work as usual.", "quiet, plain", "quiet", "policies"),
    E("autopilot_walker_2", "Porter", "All Agents Sleeping", "Nobody's told us to stop, so we're all still doing the same jobs.", "dry, matter-of-fact", "quiet", "trade"),
    E("autopilot_walker_3", "Guard", "All Agents Sleeping", "The council halls are still shut. I've got the same shift as last week.", "flat, matter-of-fact", "quiet", "policies"),
  ],
  autopilot_cart: [
    E("autopilot_cart_0", "Wagon", "All Agents Sleeping", "No new orders at the gate. I'm driving the same route as yesterday.", "quiet, steady", "quiet", "policies"),
    E("autopilot_cart_1", "Ox Cart", "All Agents Sleeping", "Nobody's changed the delivery list in weeks. I know it by heart now.", "quiet, unhurried", "quiet", "trade"),
  ],
  autopilot_ship: [
    E("autopilot_ship_0", "Trade Ship", "All Agents Sleeping", "Nobody was at the harbor office, but the dock crew unloaded us anyway.", "quiet, matter-of-fact", "quiet", "trade"),
    E("autopilot_ship_1", "Grain Ship", "All Agents Sleeping", "No new sailing orders. We'll leave on the morning tide as usual.", "calm, nautical", "quiet", "trade"),
  ],

  // ---- 11. 24 "GOVERNOR" LINES (exact indices [0..23] + {GOV_A}/{GOV_B} preserved; shared-role safe) ----
  governor_lines: [
    E("solo_outperforms_travellers", "Merchant", "Governor Praise", "I've sold more here under Governor {GOV_A} than I ever did upriver.", "businesslike, satisfied", "happy", "site"),
    E("solo_outperforms_tide", "Caretaker", "Governor Praise", "Governor {GOV_A} had the harbor road cleaned up. It was overdue.", "plain, satisfied", "happy", "site"),
    E("sleeping_gov_kilns", "Artisan", "Governor Sleeping", "No word from Governor {GOV_A} all week. We're just filling the usual orders.", "matter-of-fact", "quiet", "policies"),
    E("all_asleep_blessing", "Caretaker", "All Governors Sleeping", "All the Governors have gone quiet, but the market opened on time this morning.", "quiet, matter-of-fact", "quiet", "policies"),
    E("contested_citadel_gate", "Guard", "Gate Dispute", "Governor {GOV_A} and Governor {GOV_B} are arguing over the gate. Two carts got turned back.", "flat, weary", "worried", "signals"),
    E("twenty_govs_crane", "Porter", "Crowded Harbor", "Every house in town wants the same wharf crane this morning. The bridge is backed up.", "tired, blunt", "worried", "trade"),
    E("luxury_shortage_wine", "Patrician", "Wine Shortage", "I've sent to Governor {GOV_A}'s district for wine twice now. Still none.", "mildly annoyed, plain", "worried", "trade"),
    E("wonder_mansion_rise", "Citizen", "House Rising", "My son laid the floors in the Grand Mansion for Governor {GOV_A}.", "plain, proud", "happy", "site"),
    E("gov_charter_ink", "Courier", "Standing Charters", "Governor {GOV_A} set up standing charters. The carts leave on time without anyone asking.", "easy, matter-of-fact", "steady", "policies"),
    E("gov_sleeping_bread", "Porter", "Governor Sleeping", "No new orders from Governor {GOV_A} since Tuesday. We're still moving bread every morning.", "matter-of-fact", "quiet", "policies"),
    E("gov_rival_timber", "Merchant", "Rival Bid", "Governor {GOV_A} made an offer on the timber, then Governor {GOV_B} bid more.", "businesslike, even", "happy", "signals"),
    E("gov_joint_bridge", "Citizen", "Shared Bridge", "Governor {GOV_A} supplied the stone for the bridge. Governor {GOV_B} paid our wages.", "plain, casual", "happy", "signals"),
    E("gov_sleeping_lamps", "Caretaker", "Governor Sleeping", "Governor {GOV_A}'s hall has been dark all week, yet the street lamps still get lit.", "quiet, plain", "quiet", "policies"),
    E("gov_furniture_wait", "Patrician", "Furniture Shortage", "The joiner's finishing Governor {GOV_A}'s order before he starts on our chairs.", "resigned, plain", "worried", "policies"),
    E("gov_harbor_boom", "Sea Captain", "Port Boom", "We've been waiting on a berth all day. Governor {GOV_A} needs to build another dock.", "plain, impatient", "happy", "trade"),
    E("gov_gate_rumor", "Guard", "Gate Dispute", "Governor {GOV_B}'s men won't accept a pass signed by Governor {GOV_A}. Carts are backed up.", "flat, matter-of-fact", "steady", "signals"),
    E("gov_bakery_trust", "Artisan", "Standing Charters", "Governor {GOV_A} put the bakery on a fixed schedule. The bread's been on time ever since.", "plain, satisfied", "happy", "policies"),
    E("gov_granary_winter", "Farmer", "Full Granary", "We lost a lot of wheat to the rain before Governor {GOV_A} built the new granary.", "plain, grounded", "happy", "site"),
    E("gov_quiet_council", "Senator", "Governor Sleeping", "I went to see Governor {GOV_A} this morning. Nobody answered the door.", "even, dry", "quiet", "site"),
    E("gov_rival_wine", "Merchant", "Rival Trade", "I buy my wine from Governor {GOV_A}. Governor {GOV_B} sells it cheaper, but it's not as good.", "plain, conversational", "happy", "trade"),
    E("gov_villa_climb", "Citizen", "House Rising", "Governor {GOV_A} cleared the old huts by the canal and built proper villas there.", "plain, conversational", "happy", "site"),
    E("gov_crowded_forum", "Courier", "Crowded Forum", "Three letters from Governor {GOV_A} and two from Governor {GOV_B}. They're all marked urgent.", "brisk, dry", "steady", "signals"),
    E("gov_alone_steady", "Patrician", "Solo Master", "People said one Governor couldn't run the whole town. It seems to be working so far.", "even, understated", "happy", "site"),
    E("gov_dusk_peace", "Citizen", "Dusk Watch", "Governor {GOV_A} keeps the gate open late enough for me to walk home after work.", "relaxed, plain", "happy", "site"),
  ],

  // ---- 12. 6 MONUMENT SPECIALIST WALKERS + CHARIOTEER ----
  spec_priest: [
    E("spec_priest_0", "Priest", "Marble Temple", "We have a ceremony at noon, and I still need to set out the incense.", "calm, plain", "happy", "site"),
    E("spec_priest_1", "Priest", "Marble Temple", "I've been taking offerings all morning. Most people are asking for good weather.", "calm, plain", "steady", "site"),
  ],
  spec_actor: [
    E("spec_actor_0", "Actor", "Roman Theatre", "We open tonight and I still don't know the second act.", "natural, slightly nervous", "happy", "site"),
    E("spec_actor_1", "Actor", "Roman Theatre", "I play both brothers. There's barely time to change masks.", "dry, conversational", "happy", "site"),
  ],
  spec_gladiator: [
    E("spec_gladiator_0", "Gladiator", "Colosseum", "I'm having the strap on my shield replaced before the next bout.", "flat, practical", "steady", "site"),
    E("spec_gladiator_1", "Gladiator", "Colosseum", "My shoulder's still sore from the last fight. Only doing light practice today.", "flat, matter-of-fact", "happy", "site"),
  ],
  spec_bath_attendant: [
    E("spec_bath_attendant_0", "Bath Attendant", "Imperial Baths", "The baths are full and we're running out of clean towels.", "busy, plain", "happy", "signals"),
    E("spec_bath_attendant_1", "Bath Attendant", "Imperial Baths", "I've been feeding the furnace since dawn. The hot room takes hours to warm up.", "tired, plain", "happy", "site"),
  ],
  spec_senator: [
    E("spec_senator_0", "Senator", "Palatine Forum", "The drainage committee met all morning. We're meeting again tomorrow.", "dry, even", "happy", "site"),
    E("spec_senator_1", "Senator", "Palatine Forum", "We vote on the new road this afternoon. I haven't read the proposal yet.", "dry, understated", "steady", "policies"),
  ],
  spec_sea_captain: [
    E("spec_sea_captain_0", "Sea Captain", "Grand Port", "We docked this morning. I can't unload until the customs clerk gets here.", "plain, impatient", "happy", "trade"),
    E("spec_sea_captain_1", "Sea Captain", "Grand Port", "I've hired two more oarsmen for the return voyage. We sail when the wind changes.", "weathered, plain", "happy", "trade"),
  ],
  spec_charioteer: [
    E("spec_charioteer_0", "Charioteer", "Hippodrome", "Checking the wheel hubs before the afternoon heat. The obelisk turn is rough on axles.", "focused, practical", "happy", "site"),
    E("spec_charioteer_1", "Charioteer", "Hippodrome", "One of my horses is lame. I need to find another before the race.", "concerned, plain", "happy", "site"),
  ],

  // ---- 13. ORDER-OF-MAGNITUDE WONDERS (shared-role safe) ----
  wonders: {
    bridgeheadArch: E("wonder_arch", "Citizen", "Wonder: Triumphal Arch", "The Triumphal Arch is finished. The carts have to go through one at a time.", "plain, conversational", "happy", "site"),
    monumentTemple: E("wonder_temple", "Citizen", "Wonder: Marble Temple", "I helped set the last column at the Marble Temple.", "plain, proud", "happy", "site"),
    monumentTheatre: E("wonder_theatre", "Citizen", "Wonder: Roman Theatre", "There's a play on at the Roman Theatre tonight. I'll go if I finish early.", "plain, conversational", "happy", "site"),
    wonderImperialBaths: E("wonder_baths", "Patrician", "Wonder: Imperial Baths", "I'm going to the Imperial Baths later. It's less crowded in the evening.", "relaxed, plain", "happy", "site"),
    wonderColosseum: E("wonder_colosseum", "Guard", "Wonder: Colosseum", "There are games on at the Colosseum today. Half the shops have shut early.", "matter-of-fact", "happy", "site"),
    wonderPalatineForum: E("wonder_forum", "Patrician", "Wonder: Palatine Forum", "I have to stop at the Palatine Forum today. The clerks there take all morning.", "even, resigned", "happy", "site"),
    wonderGrandPortus: E("wonder_grand_port", "Merchant", "Wonder: Grand Port", "There's a line of ships waiting to get into the Grand Port this morning.", "businesslike, plain", "happy", "trade"),
    wonderCircusMaximus: E("wonder_hippodrome", "Merchant", "Wonder: Hippodrome", "It's race day at the Hippodrome. You won't get a wagon through until it's over.", "plain, conversational", "happy", "site"),
  },

  // ---- 14. SHIP CLASSES (4) ----
  ship_fishing: [
    E("ship_fishing_0", "Fishing Boat", "Local Catch", "Most of the fish were just beyond the breakwater today.", "plain, pleased", "happy", "trade"),
    E("ship_fishing_1", "Fishing Boat", "Local Catch", "There was fog off the cape this morning. We got a late start.", "plain, unhurried", "happy", "site"),
    E("ship_fishing_2", "Fishing Boat", "Local Catch", "I've got a tear in the net to mend before we go out again.", "tired, matter-of-fact", "steady", "site"),
  ],
  ship_grain: [
    E("ship_grain_0", "Grain Ship", "Grain Cargo", "We're carrying wheat for the granary. It's a full load this time.", "steady, plain", "steady", "trade"),
    E("ship_grain_1", "Grain Ship", "Grain Cargo", "With this much grain aboard, we need high tide to cross the sandbar.", "steady, careful", "steady", "trade"),
    E("ship_grain_2", "Grain Ship", "Grain Cargo", "The grain's stayed dry the whole way. That's most of the job.", "steady, matter-of-fact", "steady", "policies"),
  ],
  ship_trade: [
    E("ship_trade_0", "Trade Ship", "Trade Cargo", "We've got wine and cloth below deck, and buyers lined up for both.", "businesslike, plain", "steady", "trade"),
    E("ship_trade_1", "Trade Ship", "Trade Cargo", "I counted the jars twice. We're one short.", "concerned, dry", "steady", "trade"),
    E("ship_trade_2", "Trade Ship", "Trade Cargo", "Your bricks sell well down the coast. We'll take another load back with us.", "businesslike, pleased", "happy", "site"),
  ],
  ship_flagship: [
    E("ship_flagship_0", "Imperial Flagship", "Flagship", "We carry gold for the treasury. There's a guard on every hatch.", "formal, matter-of-fact", "happy", "site"),
    E("ship_flagship_1", "Imperial Flagship", "Flagship", "It takes sixty men to sail this ship, and I'm four short.", "formal, dry", "happy", "site"),
    E("ship_flagship_2", "Imperial Flagship", "Flagship", "Three more ports to visit after this one, then we head home.", "composed, unhurried", "happy", "policies"),
  ],

  // ---- 15. ROAD VEHICLES (5; cargo stays unnamed because the card subtitle shows it) ----
  veh_handcart: [
    E("veh_handcart_0", "Handcart", "Small Delivery", "The big wagons don't fit down these lanes, so I get the small deliveries.", "plain, brisk", "steady", "trade"),
    E("veh_handcart_1", "Handcart", "Small Delivery", "I greased that wheel yesterday. It's squeaking again.", "dry, plain", "steady", "trade"),
  ],
  veh_ox_cart: [
    E("veh_ox_cart_0", "Ox Cart", "Draft Haul", "I stop at the trough here to water the oxen.", "unhurried, plain", "steady", "trade"),
    E("veh_ox_cart_1", "Ox Cart", "Draft Haul", "Best to let the oxen take the hill at their own pace.", "calm, plain", "steady", "trade"),
  ],
  veh_wagon: [
    E("veh_wagon_0", "Wagon", "Freight Haul", "I had to tie the load down again after that last bend.", "practical, plain", "steady", "trade"),
    E("veh_wagon_1", "Wagon", "Freight Haul", "The road's better since they paved it. I used to break a wheel every month.", "dry, practical", "steady", "trade"),
  ],
  veh_convoy: [
    E("veh_convoy_0", "Trade Convoy", "Linked Convoy", "I'm pulling two wagons, so I need a bit of room at the corners.", "practical, plain", "happy", "trade"),
    E("veh_convoy_1", "Trade Convoy", "Linked Convoy", "We left late and we're due in before dark. We won't be stopping.", "brisk, steady", "happy", "trade"),
  ],
  veh_caravan: [
    E("veh_caravan_0", "Imperial Caravan", "Flagship Convoy", "This is the biggest load we've brought in this year. It'll take all day to unload.", "matter-of-fact", "happy", "trade"),
    E("veh_caravan_1", "Imperial Caravan", "Flagship Convoy", "We changed horses at the last stop. We should be there by noon.", "steady, plain", "happy", "trade"),
  ],
} as const;

function stripGovernorTokens(text: string): string {
  return text.replace(/\s*\{GOV_[AB]\}/g, "");
}

const RAW_CATALOG: readonly DialogueVoiceEntry[] = [
  ...LINES.patrician_happy,
  ...LINES.patrician_wine,
  ...LINES.patrician_furniture,
  ...LINES.patrician_early,
  ...LINES.patrician_citadel,
  ...LINES.porter_bread,
  ...LINES.porter_grain,
  ...LINES.porter_bricks,
  ...LINES.porter_timber,
  ...LINES.porter_wine,
  ...LINES.porter_cloth,
  ...LINES.porter_wit,
  ...LINES.merchant_boom,
  ...LINES.merchant_quiet,
  ...LINES.merchant_cross,
  ...LINES.artisan_bakery,
  ...LINES.artisan_kiln,
  ...LINES.artisan_weavery,
  ...LINES.artisan_joinery,
  ...LINES.artisan_winery,
  ...LINES.farmer_harvest,
  ...LINES.farmer_granary,
  ...LINES.farmer_early,
  ...LINES.guard_quiet,
  ...LINES.guard_citadel,
  ...LINES.guard_wonder,
  ...LINES.courier_dispatch,
  ...LINES.courier_charters,
  ...LINES.caretaker_dusk,
  ...LINES.caretaker_sleep,
  ...LINES.citizen_small,
  ...LINES.citizen_town,
  ...LINES.citizen_port,
  ...LINES.citizen_metropolis,
  ...LINES.solo_run,
  ...LINES.republic_run,
  ...LINES.charters_auto,
  ...LINES.autopilot_walker,
  ...LINES.autopilot_cart,
  ...LINES.autopilot_ship,
  ...LINES.governor_lines,
  ...LINES.spec_priest,
  ...LINES.spec_actor,
  ...LINES.spec_gladiator,
  ...LINES.spec_bath_attendant,
  ...LINES.spec_senator,
  ...LINES.spec_sea_captain,
  ...LINES.spec_charioteer,
  LINES.wonders.bridgeheadArch,
  LINES.wonders.monumentTemple,
  LINES.wonders.monumentTheatre,
  LINES.wonders.wonderImperialBaths,
  LINES.wonders.wonderColosseum,
  LINES.wonders.wonderPalatineForum,
  LINES.wonders.wonderGrandPortus,
  LINES.wonders.wonderCircusMaximus,
  ...LINES.ship_fishing,
  ...LINES.ship_grain,
  ...LINES.ship_trade,
  ...LINES.ship_flagship,
  ...LINES.veh_handcart,
  ...LINES.veh_ox_cart,
  ...LINES.veh_wagon,
  ...LINES.veh_convoy,
  ...LINES.veh_caravan,
];

/** Clean catalog with placeholders stripped for direct TTS export & strict linter checks. */
export const DIALOGUE_VOICE_CATALOG: readonly DialogueVoiceEntry[] = RAW_CATALOG.map((e) => ({
  ...e,
  text: stripGovernorTokens(e.text),
}));

function hashId(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function pick<T>(items: readonly T[], seed: number): T {
  return items[Math.abs(seed) % items.length]!;
}

export function pickCitizenName(entityId: string): string {
  return pick(ROMAN_CITIZEN_NAMES, hashId(`name:${entityId}`));
}

export function formatAgentColorCss(colorHex?: number): string {
  if (colorHex == null || !Number.isFinite(colorHex)) return "#7b6240";
  return `#${(Math.max(0, colorHex) >>> 0).toString(16).padStart(6, "0").slice(-6)}`;
}

export function resolveGovernorDisplay(
  a: AgentDistrictData,
  fallbackIndex = 0,
): { name: string; colorCss: string } {
  const id = getAgentColorIdentity(a.seat, a.index ?? fallbackIndex);
  const raw = (a.displayName ?? "").trim();
  const isRawId = !raw || /^(agent[\s_-]*\d+|s\d+)$/i.test(raw);
  return {
    name: isRawId ? id.nickname : raw,
    colorCss: isRawId ? id.baseHex : formatAgentColorCss(a.colorHex) || id.baseHex,
  };
}

function toGovernorRef(a: AgentDistrictData | null | undefined, fallbackIndex = 0): GovernorRef | null {
  if (!a) return null;
  const { name, colorCss } = resolveGovernorDisplay(a, fallbackIndex);
  return {
    seat: a.seat,
    name,
    colorCss,
    awake: Boolean(a.awake),
  };
}

function resolveGovernors(
  frame: ResearchDayFrame | null | undefined,
  preferredSeat: string | undefined,
  seed: number,
): { govA: GovernorRef | null; govB: GovernorRef | null } {
  const agents = frame?.agents ?? [];
  if (agents.length === 0) return { govA: null, govB: null };
  const prefIdx = preferredSeat ? agents.findIndex((a) => a.seat === preferredSeat) : -1;
  const primaryIdx = prefIdx >= 0 ? prefIdx : Math.abs(seed) % agents.length;
  const primary = agents[primaryIdx]!;
  let rival: AgentDistrictData | null = null;
  let rivalIdx = 0;
  if (agents.length > 1) {
    const others = agents
      .map((a, idx) => ({ a, idx }))
      .filter(({ a }) => a.seat !== primary.seat);
    if (others.length > 0) {
      const chosen = pick(others, seed + 7);
      rival = chosen.a;
      rivalIdx = chosen.idx;
    }
  }
  return { govA: toGovernorRef(primary, primaryIdx), govB: toGovernorRef(rival, rivalIdx) };
}

function interpolateGovernorQuote(
  template: string,
  govA: GovernorRef | null,
  govB: GovernorRef | null,
): { quote: string; segments: DialogueSegment[] } {
  const re = /\{(GOV_A|GOV_B)\}/g;
  const segments: DialogueSegment[] = [];
  let plain = "";
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(template)) !== null) {
    const before = template.slice(cursor, match.index);
    const gov = match[1] === "GOV_A" ? govA : govB;
    if (gov) {
      if (before) {
        segments.push({ type: "text", text: before });
        plain += before;
      }
      segments.push({ type: "governor", governor: gov });
      plain += gov.name;
    } else {
      // No live Governor record for this slot — keep prose smooth without curly braces.
      const cleaned = before.replace(/\s+$/, "");
      if (cleaned) {
        segments.push({ type: "text", text: cleaned });
        plain += cleaned;
      }
    }
    cursor = match.index + match[0].length;
  }
  const rest = template.slice(cursor);
  if (rest) {
    segments.push({ type: "text", text: rest });
    plain += rest;
  }
  return { quote: plain, segments };
}

export function stripQuoteMarks(text: string): string {
  return (text ?? "").trim().replace(/^[\u201c\u201d"'\u2018\u2019]+|[\u201c\u201d"'\u2018\u2019]+$/g, "");
}

const ACTION_LABELS: Record<PhenomenonActionKind, string> = {
  policies: "View Policies →",
  trade: "View Trade Route →",
  signals: "View Signals →",
  site: "Go to the Site →",
};

function buildAction(
  kind: PhenomenonActionKind | undefined,
  entity: PickedLivingEntity,
  govA: GovernorRef | null,
): PhenomenonAction | null {
  const k = kind ?? (entity.tripId ? "trade" : "site");
  return {
    kind: k,
    label: ACTION_LABELS[k],
    seat: govA?.seat ?? entity.agentSeat,
    tripId: entity.tripId ?? null,
    worldPos: entity.worldPos,
  };
}

function cleanGood(raw?: string): string {
  const g = (raw ?? "").trim().toLowerCase();
  if (!g || g === "none" || g === "all") return "supplies";
  return g;
}

function cleanPlace(raw?: string, fallback: string = WORLD_NAMES.storage.warehouse): string {
  const s = (raw ?? "").trim();
  if (!s) return fallback;
  const low = s.toLowerCase();
  if (low.includes("granary") || low.includes("farm") || low.includes("bakery")) return WORLD_NAMES.storage.granary;
  if (low.includes("warehouse") || low.includes("stockpile")) return WORLD_NAMES.storage.warehouse;
  if (low.includes("harbor") || low.includes("emporium") || low.includes("dock")) return WORLD_NAMES.storage.harbor;
  if (low.includes("great house") || low.includes("villa") || low.includes("mansion")) return WORLD_NAMES.storage.villa;
  if (low.includes("citadel") || low.includes("castle")) return WORLD_NAMES.storage.citadel;
  if (low.includes("house") || low.includes("insula")) return WORLD_NAMES.storage.house;
  return s.replace(/^\w/, (c) => c.toUpperCase());
}

export function isAllAgentsSleeping(frame: ResearchDayFrame | null | undefined): boolean {
  if (!frame || frame.agents.length === 0) return false;
  return frame.agents.every((a) => !a.awake);
}

function findAgentName(frame: ResearchDayFrame | null | undefined, seat?: string): string | null {
  if (!frame || !seat) return null;
  const idx = frame.agents.findIndex((x) => x.seat === seat);
  if (idx < 0) return null;
  return resolveGovernorDisplay(frame.agents[idx]!, idx).name;
}

function shortScoreLabel(score: number): string {
  if (score >= 1_000_000_000) return `${(score / 1_000_000_000).toFixed(1)}B`;
  if (score >= 1_000_000) return `${(score / 1_000_000).toFixed(1)}M`;
  if (score >= 1_000) return `${(score / 1_000).toFixed(1)}k`;
  return String(Math.round(score));
}

/** Canonical Order-of-Magnitude Wonder Ladder lookup (delegates to `ui/achievements/milestones.ts`). */
function highestUnlockedWonder(score: number): DialogueVoiceEntry | null {
  const key = highestUnlockedWonderKey(score);
  return key ? LINES.wonders[key] : null;
}

function pickGovernorLine(
  frame: ResearchDayFrame | null | undefined,
  roleLow: string,
  govA: GovernorRef | null,
  govB: GovernorRef | null,
  seed: number,
): DialogueVoiceEntry | null {
  if (!frame || !govA) return null;
  const allSleeping = isAllAgentsSleeping(frame);
  const agentCount = frame.agents?.length ?? 0;
  const hasRefusal = (frame.totalRefusalsToday ?? 0) > 0;
  const shortWine = (frame.agents ?? []).some((a) => (a.roles?.winery?.count ?? 0) === 0);
  const maxHouse = Math.max(0, ...(frame.agents ?? []).map((a) => a.maxHouseLevel ?? 0));

  if (allSleeping && (roleLow.includes("caretaker") || roleLow.includes("senator"))) {
    return roleLow.includes("senator") ? LINES.governor_lines[18]! : LINES.governor_lines[3]!;
  }
  if (govA && !govA.awake && (roleLow.includes("artisan") || roleLow.includes("porter") || roleLow.includes("caretaker"))) {
    return roleLow.includes("artisan")
      ? LINES.governor_lines[2]!
      : roleLow.includes("porter")
        ? LINES.governor_lines[9]!
        : LINES.governor_lines[12]!;
  }
  if (hasRefusal && govB && (roleLow.includes("guard") || roleLow.includes("courier") || roleLow.includes("merchant"))) {
    return roleLow.includes("guard") ? LINES.governor_lines[4]! : roleLow.includes("courier") ? LINES.governor_lines[21]! : LINES.governor_lines[10]!;
  }
  if (agentCount >= 10 && roleLow.includes("porter")) {
    return LINES.governor_lines[5]!;
  }
  if (agentCount === 1 && (roleLow.includes("merchant") || roleLow.includes("caretaker") || roleLow.includes("patrician"))) {
    return roleLow.includes("merchant")
      ? LINES.governor_lines[0]!
      : roleLow.includes("caretaker")
        ? LINES.governor_lines[1]!
        : LINES.governor_lines[22]!;
  }
  if (shortWine && roleLow.includes("patrician") && maxHouse >= 9) {
    return LINES.governor_lines[6]!;
  }
  if (maxHouse >= 10 && roleLow.includes("citizen")) {
    return LINES.governor_lines[7]!;
  }
  // Occasional lived-in Governor chatter (~1 in 4) across citizens & specialists
  if (seed % 4 === 0) {
    const candidates = govB
      ? [
          LINES.governor_lines[8]!,
          LINES.governor_lines[10]!,
          LINES.governor_lines[11]!,
          LINES.governor_lines[15]!,
          LINES.governor_lines[16]!,
          LINES.governor_lines[17]!,
          LINES.governor_lines[19]!,
          LINES.governor_lines[20]!,
          LINES.governor_lines[23]!,
        ]
      : [
          LINES.governor_lines[0]!,
          LINES.governor_lines[1]!,
          LINES.governor_lines[8]!,
          LINES.governor_lines[16]!,
          LINES.governor_lines[17]!,
          LINES.governor_lines[20]!,
          LINES.governor_lines[22]!,
          LINES.governor_lines[23]!,
        ];
    return pick(candidates, seed);
  }
  return null;
}

export function resolveLivingDialogue(
  entity: PickedLivingEntity,
  frame: ResearchDayFrame | null | undefined,
  variantOffset = 0,
): LivingDialogue {
  const day = frame?.day ?? 1;
  const score = frame?.score ?? 0;
  const castleLvl = frame?.castle?.level ?? 1;
  const agentCount = frame?.agents?.length ?? 0;
  const totalBuildings = frame?.totalBuildings ?? 0;
  const allSleeping = isAllAgentsSleeping(frame);
  const seed = hashId(`${entity.kind}:${entity.id}:${Math.floor(day / 2)}`) + Math.max(0, Math.floor(variantOffset)) * 17;
  const roleLow = `${entity.role} ${entity.label}`.toLowerCase();
  const ownerName = findAgentName(frame, entity.agentSeat);
  const good = cleanGood(entity.cargoGood);
  const dest = cleanPlace(entity.targetRole, good === "grain" || good === "bread" ? WORLD_NAMES.storage.granary : WORLD_NAMES.storage.warehouse);
  const highAutomation = totalBuildings >= 250 || castleLvl >= 7;
  const citizenName = pickCitizenName(entity.id);
  const { govA, govB } = resolveGovernors(frame, entity.agentSeat, seed);

  const build = (title: string, subtitle: string, e: DialogueVoiceEntry, overrideAction?: PhenomenonActionKind): LivingDialogue => {
    const usesGovA = e.text.includes("{GOV_A}");
    const usesGovB = e.text.includes("{GOV_B}");
    const { quote, segments } = interpolateGovernorQuote(e.text, govA, govB);
    return {
      title,
      subtitle,
      quote,
      voiceKey: e.voiceKey,
      mood: e.mood,
      citizenName: entity.kind === "walker" ? citizenName : title,
      roleBadge: title,
      governorA: usesGovA ? govA : govA,
      governorB: usesGovB ? govB : null,
      segments,
      phenomenonAction: buildAction(overrideAction ?? e.actionKind, entity, govA),
    };
  };

  // 1. All Agents Sleeping (Act II Autopilot) hook across Caretaker, Walkers, Carts & Ships
  if (allSleeping && (roleLow.includes("caretaker") || seed % 2 === 0)) {
    if (entity.kind === "ship") {
      return build(
        entity.label || entity.role,
        `${entity.origin ? `${entity.origin} · ` : ""}Day ${day} · Quiet Harbor`,
        pick(LINES.autopilot_ship, seed),
      );
    }
    if (entity.kind === "cart") {
      return build(
        entity.label || entity.role,
        `Hauling ${good} to ${dest} · Standing Order`,
        pick(LINES.autopilot_cart, seed),
      );
    }
    if (roleLow.includes("caretaker")) {
      return build(WORLD_NAMES.walkers.caretaker, `Day ${day} · All councils quiet`, pick(LINES.caretaker_sleep, seed));
    }
    return build(entity.label || WORLD_NAMES.walkers.citizen, `Day ${day} · All councils quiet`, pick(LINES.autopilot_walker, seed));
  }

  // 2. Ships (Fishing Boat, Grain Ship, Trade Ship, Imperial Flagship)
  if (entity.kind === "ship") {
    const stateLabel = (entity.state ?? "sailing").replace(/_/g, " ");
    if (roleLow.includes("flagship")) {
      return build(WORLD_NAMES.ships.imperial_flagship, `Treasury ${shortScoreLabel(score)} · ${stateLabel}`, pick(LINES.ship_flagship, seed));
    }
    if (roleLow.includes("trade") || roleLow.includes("wine")) {
      return build(WORLD_NAMES.ships.wine_galley, `${entity.origin ?? "Southern Coast"} · ${stateLabel}`, pick(LINES.ship_trade, seed));
    }
    if (roleLow.includes("grain")) {
      return build(WORLD_NAMES.ships.grain_ship, `${entity.origin ?? "River Farms"} · ${stateLabel}`, pick(LINES.ship_grain, seed));
    }
    return build(entity.label || WORLD_NAMES.ships.fishing_boat, `${entity.origin ?? "Outer Bay"} · ${stateLabel}`, pick(LINES.ship_fishing, seed));
  }

  // 3. Road Vehicles (Handcart, Ox Cart, Wagon, Trade Convoy, Imperial Caravan)
  if (entity.kind === "cart") {
    const sub = `${ownerName ? `${ownerName} · ` : ""}${good} to ${dest}`;
    if (roleLow.includes("caravan")) return build(WORLD_NAMES.vehicles.caravan, sub, pick(LINES.veh_caravan, seed));
    if (roleLow.includes("convoy")) return build(WORLD_NAMES.vehicles.convoy, sub, pick(LINES.veh_convoy, seed));
    if (roleLow.includes("wagon")) return build(WORLD_NAMES.vehicles.wagon, sub, pick(LINES.veh_wagon, seed));
    if (roleLow.includes("ox")) return build(WORLD_NAMES.vehicles.oxCart, sub, pick(LINES.veh_ox_cart, seed));
    return build(entity.label || WORLD_NAMES.vehicles.handcart, sub, pick(LINES.veh_handcart, seed));
  }

  // 4. 6 Monument Specialist Walkers + Charioteer
  if (roleLow.includes("priest")) return build(WORLD_NAMES.walkers.priest, WORLD_NAMES.wonders.monumentTemple, pick(LINES.spec_priest, seed));
  if (roleLow.includes("actor")) return build(WORLD_NAMES.walkers.actor, WORLD_NAMES.wonders.monumentTheatre, pick(LINES.spec_actor, seed));
  if (roleLow.includes("gladiator")) return build(WORLD_NAMES.walkers.gladiator, WORLD_NAMES.wonders.wonderColosseum, pick(LINES.spec_gladiator, seed));
  if (roleLow.includes("bath attendant") || roleLow.includes("attendant")) return build(WORLD_NAMES.walkers.bathAttendant, WORLD_NAMES.wonders.wonderImperialBaths, pick(LINES.spec_bath_attendant, seed));
  if (roleLow.includes("senator")) return build(WORLD_NAMES.walkers.senator, WORLD_NAMES.wonders.wonderPalatineForum, pick(LINES.spec_senator, seed));
  if (roleLow.includes("sea captain") || roleLow.includes("captain")) return build(WORLD_NAMES.walkers.seaCaptain, WORLD_NAMES.wonders.wonderGrandPortus, pick(LINES.spec_sea_captain, seed));
  if (roleLow.includes("charioteer")) return build(WORLD_NAMES.walkers.charioteer, WORLD_NAMES.wonders.wonderCircusMaximus, pick(LINES.spec_charioteer, seed));

  // 5. Simulation-Hook Spotlights (Wonder Unlocked, Solo vs Republic, Standing Charters)
  const wonder = highestUnlockedWonder(score);
  if (wonder && seed % 7 === 0 && (roleLow.includes("citizen") || roleLow.includes("guard") || roleLow.includes("merchant") || roleLow.includes("patrician"))) {
    return build(entity.label || wonder.speakerRole, `Wonder · ${shortScoreLabel(score)}`, wonder);
  }
  if (agentCount === 1 && seed % 5 === 0) {
    return build(entity.label || WORLD_NAMES.walkers.citizen, `Day ${day} · One House`, pick(LINES.solo_run, seed));
  }
  if (agentCount >= 10 && seed % 6 === 0 && (roleLow.includes("citizen") || roleLow.includes("patrician") || roleLow.includes("merchant"))) {
    return build(entity.label || WORLD_NAMES.walkers.citizen, `Day ${day} · ${agentCount} Houses`, pick(LINES.republic_run, seed));
  }
  if (highAutomation && seed % 8 === 0 && (roleLow.includes("citizen") || roleLow.includes("porter") || roleLow.includes("merchant"))) {
    return build(entity.label || WORLD_NAMES.walkers.citizen, `Day ${day} · Standing Charters`, pick(LINES.charters_auto, seed));
  }

  // 6. Lived-in Governor gossip / praise / disputes (Helium Scriptwriter 24)
  if (!roleLow.includes("artisan") || seed % 4 === 0) {
    const govEntry = pickGovernorLine(frame, roleLow, govA, govB, seed);
    if (govEntry && !(roleLow.includes("porter") && entity.cargoGood)) {
      const displayRole = entity.label || govEntry.speakerRole;
      return build(displayRole, `${govEntry.bucket} · Day ${day}`, govEntry);
    }
  }

  // 7. All 9 Core Walker Roles
  if (roleLow.includes("patrician") || roleLow.includes("politician")) {
    const shortWine = (frame?.agents ?? []).some((a) => (a.roles.winery?.count ?? 0) === 0);
    const shortFurn = (frame?.agents ?? []).some((a) => (a.roles.joinery?.count ?? 0) === 0);
    const sub = `${ownerName ? `${ownerName} · ` : ""}Near ${WORLD_NAMES.storage.villa}`;
    if (shortWine && seed % 2 === 0) return build(WORLD_NAMES.walkers.patrician, sub, pick(LINES.patrician_wine, seed));
    if (shortFurn && seed % 3 === 0) return build(WORLD_NAMES.walkers.patrician, sub, pick(LINES.patrician_furniture, seed));
    if (score < 10_000 && castleLvl < 4) return build(WORLD_NAMES.walkers.patrician, sub, pick(LINES.patrician_early, seed));
    if (castleLvl >= 7 && seed % 2 === 1) return build(WORLD_NAMES.walkers.patrician, `Citadel L${castleLvl}`, pick(LINES.patrician_citadel, seed));
    return build(WORLD_NAMES.walkers.patrician, `Treasury ${shortScoreLabel(score)}`, pick(LINES.patrician_happy, seed));
  }

  if (roleLow.includes("porter")) {
    const sub = `Carrying ${good} to ${dest}`;
    if (good === "bread") return build(WORLD_NAMES.walkers.porter, sub, pick(LINES.porter_bread, seed));
    if (good === "grain" || good === "wheat") return build(WORLD_NAMES.walkers.porter, sub, pick(LINES.porter_grain, seed));
    if (good === "bricks" || good === "clay") return build(WORLD_NAMES.walkers.porter, sub, pick(LINES.porter_bricks, seed));
    if (good === "timber" || good === "wood" || good === "furniture") return build(WORLD_NAMES.walkers.porter, sub, pick(LINES.porter_timber, seed));
    if (good === "wine") return build(WORLD_NAMES.walkers.porter, sub, pick(LINES.porter_wine, seed));
    if (good === "cloth" || good === "flax") return build(WORLD_NAMES.walkers.porter, sub, pick(LINES.porter_cloth, seed));
    return build(WORLD_NAMES.walkers.porter, sub, pick(LINES.porter_wit, seed));
  }

  if (roleLow.includes("merchant")) {
    if ((frame?.carts?.length ?? 0) >= 6) return build(WORLD_NAMES.walkers.merchant, `Day ${day} · Active Trade`, pick(LINES.merchant_boom, seed));
    if (agentCount >= 4 && seed % 2 === 0) return build(WORLD_NAMES.walkers.merchant, `Cross-District Trade`, pick(LINES.merchant_cross, seed));
    return build(WORLD_NAMES.walkers.merchant, `Day ${day} · Market`, pick(LINES.merchant_quiet, seed));
  }

  if (roleLow.includes("artisan")) {
    const home = (entity.homeRole ?? good).toLowerCase();
    if (home.includes("bakery") || home.includes("bread")) return build(WORLD_NAMES.walkers.artisan, WORLD_NAMES.storage.bakery, pick(LINES.artisan_bakery, seed));
    if (home.includes("kiln") || home.includes("brick") || home.includes("clay")) return build(WORLD_NAMES.walkers.artisan, WORLD_NAMES.storage.kiln, pick(LINES.artisan_kiln, seed));
    if (home.includes("weav") || home.includes("cloth") || home.includes("flax")) return build(WORLD_NAMES.walkers.artisan, WORLD_NAMES.storage.weavery, pick(LINES.artisan_weavery, seed));
    if (home.includes("joiner") || home.includes("timber") || home.includes("furniture")) return build(WORLD_NAMES.walkers.artisan, WORLD_NAMES.storage.joinery, pick(LINES.artisan_joinery, seed));
    return build(WORLD_NAMES.walkers.artisan, WORLD_NAMES.storage.winery, pick(LINES.artisan_winery, seed));
  }

  if (roleLow.includes("farmer")) {
    if (score < 5_000) return build(WORLD_NAMES.walkers.farmer, WORLD_NAMES.storage.farm, pick(LINES.farmer_early, seed));
    if (seed % 2 === 0) return build(WORLD_NAMES.walkers.farmer, WORLD_NAMES.storage.granary, pick(LINES.farmer_granary, seed));
    return build(WORLD_NAMES.walkers.farmer, WORLD_NAMES.storage.farm, pick(LINES.farmer_harvest, seed));
  }

  if (roleLow.includes("guard")) {
    if (wonder && seed % 3 === 0) return build(WORLD_NAMES.walkers.guard, `Wonder Patrol · Day ${day}`, pick(LINES.guard_wonder, seed));
    if (castleLvl >= 7 && seed % 2 === 0) return build(WORLD_NAMES.walkers.guard, `Citadel L${castleLvl}`, pick(LINES.guard_citadel, seed));
    return build(WORLD_NAMES.walkers.guard, `Patrol · Day ${day}`, pick(LINES.guard_quiet, seed));
  }

  if (roleLow.includes("courier")) {
    if (highAutomation && seed % 2 === 0) return build(WORLD_NAMES.walkers.courier, `Standing Charters`, pick(LINES.courier_charters, seed));
    return build(WORLD_NAMES.walkers.courier, `Dispatch · Day ${day}`, pick(LINES.courier_dispatch, seed));
  }

  if (roleLow.includes("caretaker")) {
    return build(WORLD_NAMES.walkers.caretaker, `Lanterns · Day ${day}`, pick(LINES.caretaker_dusk, seed));
  }

  // Ordinary Citizen — scales naturally across 4 city tiers
  if (score >= 1_000_000 || castleLvl >= 10) return build(WORLD_NAMES.walkers.citizen, `Day ${day} · Imperial Metropolis`, pick(LINES.citizen_metropolis, seed));
  if (score >= 200_000 || castleLvl >= 7) return build(WORLD_NAMES.walkers.citizen, `Day ${day} · Prospering Port`, pick(LINES.citizen_port, seed));
  if (score >= 20_000 || castleLvl >= 4) return build(WORLD_NAMES.walkers.citizen, `Day ${day} · Growing Town`, pick(LINES.citizen_town, seed));
  return build(WORLD_NAMES.walkers.citizen, `Day ${day} · Early Settlement`, pick(LINES.citizen_small, seed));
}
