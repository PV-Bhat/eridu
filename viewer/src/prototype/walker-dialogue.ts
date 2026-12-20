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
  // ---- 1. PATRICIAN (snobbish, refined, mildly inconvenienced) ----
  patrician_happy: [
    E("patrician_happy_0", "Patrician", "Prosperous Villa", "Careful of the dust, please, this toga was brushed at dawn. Still, the marble gleams nicely today, and the noise stayed downhill.", "refined, airy, faintly smug", "happy", "site"),
    E("patrician_happy_1", "Patrician", "Prosperous Villa", "I meant to check my estate accounts, truly, then the sun hit the courtyard just right. One simply cannot rush a proper afternoon.", "velvety, languid, aristocratic", "happy", "policies"),
    E("patrician_happy_2", "Patrician", "Prosperous Villa", "Do look at those cornices across the lane. Slightly ostentatious, perhaps, though my cousin would weep if she saw how clean this block looks.", "cultured, snobbish, pleased", "happy", "site"),
  ],
  patrician_wine: [
    E("patrician_wine_0", "Patrician", "Wine Shortage", "Excuse me, do you smell vinegar? No, just my cellar running dry. Hosting six guests tonight with nothing fit to pour is sheer barbarism.", "indignant, silkily dramatic", "worried", "trade"),
    E("patrician_wine_1", "Patrician", "Wine Shortage", "Ah, traveler, tell me a decent wine cart rolled in. I refuse to insult my silver goblets with ordinary river water.", "refined, mildly appalled", "worried", "trade"),
    E("patrician_wine_2", "Patrician", "Wine Shortage", "Freshly painted frescoes and immaculate columns, yet not one respectable vintage in town. Honestly, what is the harbor doing?", "snobbish, exasperated", "worried", "trade"),
  ],
  patrician_furniture: [
    E("patrician_furniture_0", "Patrician", "Furniture Shortage", "Oh, do not ask where I am rushing. The joiner promised proper cedar chairs, and my guests are currently perched on wicker baskets.", "refined, mortified, dry wit", "worried", "policies"),
    E("patrician_furniture_1", "Patrician", "Furniture Shortage", "Three weeks for a single carved table, and they wonder why a patrician loses patience. Honestly, raw pine crates belong in stables.", "pompous, mildly outraged", "worried", "policies"),
    E("patrician_furniture_2", "Patrician", "Furniture Shortage", "One asks for a chair that neither creaks nor splinters fine linen. Apparently that counts as a luxury around here.", "composed, frosty, amused", "worried", "policies"),
  ],
  patrician_early: [
    E("patrician_early_0", "Patrician", "Early Settlement", "Oh, mind the mud on my hems. Modest little street for now, I admit, though the river breeze saves me from regretting the plot.", "polite, delicate, optimistic", "steady", "site"),
    E("patrician_early_1", "Patrician", "Early Settlement", "Hardly a proper portico in sight yet, just cottages and a terribly loud wagon. Still, good land is good land before the crowds arrive.", "airy, dryly hopeful", "steady", "site"),
  ],
  patrician_citadel: [
    E("patrician_citadel_0", "Patrician", "Citadel Upgrade", "Splendid new travertine on the Citadel, wouldn't you agree? Slightly overshadows my terrace, naturally, though I suppose I forgive them.", "admiring, aristocratic, dry", "happy", "site"),
    E("patrician_citadel_1", "Patrician", "Citadel Upgrade", "The builders finally hid that dreadful scaffolding up at the Citadel. One can sip chilled wine in peace without staring at timber.", "pleased, snobbish, wry", "happy", "site"),
  ],

  // ---- 2. PORTER (sweaty, blunt, wry working-class humor) ----
  porter_bread: [
    E("porter_bread_0", "Porter", "Bread", "Outta the way, friend, hot loaves coming uphill! Must be nice strolling empty-handed while I smell like honey and sweat.", "blunt, cheeky, brisk", "steady", "trade"),
    E("porter_bread_1", "Porter", "Bread", "Hauling warm bread to the granary again. Hands are cooked, boots are shot, and I still haven't had breakfast myself.", "gritty, wry, warm", "happy", "trade"),
  ],
  porter_grain: [
    E("porter_grain_0", "Porter", "Grain", "Yeah, yeah, admire the scenery! Not like this sack of wheat weighs half a mule or my knees aren't knocking together.", "sweaty, blunt, dry humor", "steady", "trade"),
    E("porter_grain_1", "Porter", "Grain", "Big harvest means heavy sacks and rich bakers. Funny how my shoulders never seem to get a raise.", "earthy, sarcastic, upbeat", "steady", "trade"),
  ],
  porter_bricks: [
    E("porter_bricks_0", "Porter", "Bricks", "Hot clay off the kiln, watch your shins! Half the masons snatch these off my back before I even catch my breath.", "gruff, panting, funny", "steady", "trade"),
    E("porter_bricks_1", "Porter", "Bricks", "Two hundred steps uphill with fired brick. Tell a patrician to try it once without ruining his spotless hair.", "blunt, wry, stubborn", "steady", "trade"),
  ],
  porter_timber: [
    E("porter_timber_0", "Porter", "Timber", "Mind the cedar beams, friend, they bite harder than I do. Splinters in both thumbs and sawdust in every tooth.", "rugged, blunt, dry wit", "steady", "trade"),
    E("porter_timber_1", "Porter", "Timber", "Every fancy roof beam on the hill rides up here on my collarbones. Glad somebody stays clean enough to enjoy the shade.", "grumpy, wry, hearty", "steady", "trade"),
  ],
  porter_wine: [
    E("porter_wine_0", "Porter", "Wine", "Easy, easy! Two amphorae of red for the rich folks upstairs. Crack one drop and I'll be paying it off till I'm gray.", "sweaty, nervous, wry", "steady", "trade"),
  ],
  porter_cloth: [
    E("porter_cloth_0", "Porter", "Cloth", "Soft linen from the weavery! After hauling rock all Tuesday, carrying fluff feels like stealing a nap on the clock.", "relieved, cheeky, cheerful", "happy", "trade"),
  ],
  porter_wit: [
    E("porter_wit_0", "Porter", "Heavy Load", "Swear on my aching ankles, stones got heavier since last spring. Must be all that fancy marble dust settling in.", "weary, deadpan funny", "steady", "site"),
    E("porter_wit_1", "Porter", "Heavy Load", "Why is the granary always uphill from wherever I start? Next life I'm coming back as a senator on a garden bench.", "sweaty, blunt, comical", "steady", "site"),
    E("porter_wit_2", "Porter", "Heavy Load", "Same heavy sack, same crooked curb, same chalk note on the wall. At least nobody's yelling in my ear today.", "dry, grounded, calm", "steady", "policies"),
  ],

  // ---- 3. MERCHANT (fast-talking, shrewd, opportunistic) ----
  merchant_boom: [
    E("merchant_boom_0", "Merchant", "Trade Boom", "Hey, quick question, need timber? Coin's spinning fast today, three buyers bid on my lot before I even unrolled the tarp!", "fast-talking, electric, shrewd", "happy", "trade"),
    E("merchant_boom_1", "Merchant", "Trade Boom", "Buy early, friend, rates climb by sundown! Full bays, hungry ships, and margins fat enough to smile at.", "slick, confident, bright", "happy", "trade"),
    E("merchant_boom_2", "Merchant", "Trade Boom", "Wait, don't walk away! Good linen, fair weight, only a tiny markup while harbor fees keep squeezing me dry.", "opportunistic, peppy, wry", "happy", "trade"),
  ],
  merchant_quiet: [
    E("merchant_quiet_0", "Merchant", "Quiet Market", "Dead slow today, just me, three gulls, and a brutal stall fee. Want a deal on slightly bruised figs? I'm practically weeping here.", "fast, dry, hustling", "steady", "site"),
    E("merchant_quiet_1", "Merchant", "Quiet Market", "Holding my price till the grain wagons hit the square. Smart coin waits for the hungry crowd, friend.", "shrewd, brisk, playful", "steady", "trade"),
  ],
  merchant_cross: [
    E("merchant_cross_0", "Merchant", "Cross-District Trade", "My neighbor burns fine brick, I press sweet wine, boom, clean swap! Zero middlemen, zero bridge tolls eating my profit.", "fast-talking, cheerful, sly", "happy", "signals"),
    E("merchant_cross_1", "Merchant", "Cross-District Trade", "Ten accents at one corner means ten different prices to haggle. Best afternoon sport in the whole town, trust me.", "lively, shrewd, upbeat", "happy", "signals"),
  ],

  // ---- 4. ARTISAN (prickly perfectionist) ----
  artisan_bakery: [
    E("artisan_bakery_0", "Artisan", "Bakery", "Careful, don't rush the dough! Half these amateurs pull loaves out two minutes early and ruin the whole blistered crust.", "prickly, proud, exacting", "happy", "trade"),
  ],
  artisan_kiln: [
    E("artisan_kiln_0", "Artisan", "Kiln", "Look at that clay, fired even right to the core. Any lazy apprentice rushes kiln heat and hands you bricks that crumble in July.", "sharp, sturdy, perfectionist", "steady", "site"),
  ],
  artisan_weavery: [
    E("artisan_weavery_0", "Artisan", "Weavery", "See this weave? Straight to the thread! You catch one crooked tension line on a loom and it haunts your sleep all week.", "focused, testy, proud", "steady", "site"),
  ],
  artisan_joinery: [
    E("artisan_joinery_0", "Artisan", "Joinery", "Test that mortise joint, zero wobble! Anyone slapping green oak together with iron nails shouldn't be allowed near a chisel.", "prickly, exacting, proud", "happy", "site"),
  ],
  artisan_winery: [
    E("artisan_winery_0", "Artisan", "Winery", "Do not rush the press! Crush the seeds too hard and you turn sweet grapes bitter. Patience separates wine from swamp water.", "opinionated, gruff, proud", "happy", "trade"),
  ],

  // ---- 5. FARMER (earthy, weather-obsessed, stubbornly proud) ----
  farmer_harvest: [
    E("farmer_harvest_0", "Farmer", "Harvest", "Smell that wind? Dry off the south ridge, good omen for reaping. City folks never bother looking up at the clouds till supper vanishes.", "earthy, blunt, weathered", "happy", "site"),
    E("farmer_harvest_1", "Farmer", "Harvest", "Been cutting wheat since the stars went out. Tell your cushioned cousins bread doesn't just sprout out of bakery baskets.", "hearty, teasing, stubborn", "happy", "trade"),
  ],
  farmer_granary: [
    E("farmer_granary_0", "Farmer", "Full Granary", "Granary's packed dry right to the rafters. Let the autumn squall rattle the shutters now, honest soil beat it fair and square.", "proud, grounded, warm", "happy", "site"),
    E("farmer_granary_1", "Farmer", "Full Granary", "Cloud bank building west, good thing my sacks are already inside. You learn to respect rain after twenty seasons in the mud.", "calm, earthy, wry", "happy", "trade"),
  ],
  farmer_early: [
    E("farmer_early_0", "Farmer", "Early Soil", "Feels thick and sweet under a boot heel, this river loam. Laugh at the mud now, friend, it'll be feeding your grandkids.", "stubborn, warm, earthy", "steady", "site"),
    E("farmer_early_1", "Farmer", "Early Soil", "Frost held off late and the furrow lies clean. Keep building houses uphill, just don't pave over my good barley strip.", "simple, protective, wry", "happy", "site"),
  ],

  // ---- 6. GUARD (gruff, clipped, dry veteran soldier humor) ----
  guard_quiet: [
    E("guard_quiet_0", "Guard", "Quiet Patrol", "Move along, citizen. Quiet shift, sore heels, no drunks in the fountain yet. I'll take boring over busy.", "gruff, clipped, dry", "steady", "site"),
    E("guard_quiet_1", "Guard", "Quiet Patrol", "Don't look at that alley, already checked it. Just one feral cat and a wagon wheel older than my sergeant.", "terse, deadpan, veteran", "steady", "site"),
  ],
  guard_citadel: [
    E("guard_citadel_0", "Guard", "Citadel Pride", "Double shift below the Citadel again. At least the marble stops the wind better than the old timber watchtower did.", "clipped, stoic, dry wit", "happy", "site"),
    E("guard_citadel_1", "Guard", "Citadel Pride", "New boots? Still breaking them in. Ten years guarding stone steps and my toes still hate every reckless turnip cart.", "gruff, weathered, calm", "happy", "policies"),
  ],
  guard_wonder: [
    E("guard_wonder_0", "Guard", "Wonder Watch", "Step right, keep walking. Half my job now is peeling gawking strangers out of the lane before a wagon flattens them.", "clipped, amused, blunt", "happy", "site"),
    E("guard_wonder_1", "Guard", "Wonder Watch", "Used to watch muddy ditches in the rain. Now I guard a monument. Still hurts my back standing still, though.", "veteran, dry, understated", "happy", "site"),
  ],

  // ---- 7. COURIER (breathless, hurried, clipped) ----
  courier_dispatch: [
    E("courier_dispatch_0", "Courier", "Dispatch", "Can't stop! Sealed order, wet ink, harbor master waiting! Mind the elbow, coming through at a dead sprint!", "breathless, rapid, urgent", "steady", "signals"),
    E("courier_dispatch_1", "Courier", "Dispatch", "Three bridges! Four seals! Calves on fire! Nice chatting, really, catch me when I stop running!", "clipped, frantic, cheerful", "steady", "signals"),
  ],
  courier_charters: [
    E("courier_charters_0", "Courier", "Standing Charters", "Half a pouch today! Weird, right? Standing charters cut my errands in two, still running out of habit though!", "panting, brisk, amazed", "quiet", "policies"),
    E("courier_charters_1", "Courier", "Standing Charters", "Used to sprint six laps just for one wagon stamp! Now the carts roll on their own, gotta go!", "fast, clipped, wry", "steady", "policies"),
  ],

  // ---- 8. CARETAKER (quietly fussy, tidy, observant) ----
  caretaker_dusk: [
    E("caretaker_dusk_0", "Caretaker", "Dusk & Night", "Ooh, mind that chipped curbstone on your left. Just trimming the lamps so nobody trips before the oil settles.", "soft, fussy, observant", "quiet", "site"),
    E("caretaker_dusk_1", "Caretaker", "Dusk & Night", "Three fig leaves blew right back onto the clean steps I just swept. Do tell your friends to wipe their sandals.", "quiet, tidy, gently exasperated", "quiet", "site"),
  ],
  caretaker_sleep: [
    E("caretaker_sleep_0", "Caretaker", "All Agents Sleeping", "Not a peep from the hilltop halls in weeks, yet every lantern wick still burns straight. Oddly tidy, isn't it?", "hushed, fussy, wondrous", "quiet", "policies"),
    E("caretaker_sleep_1", "Caretaker", "All Agents Sleeping", "I dusted the forum benches this morning and noticed nobody's left a single scrap of parchment. Quietest season I recall.", "soft, observant, gentle", "quiet", "policies"),
    E("caretaker_sleep_2", "Caretaker", "All Agents Sleeping", "Shutters latched, alleys swept, and that crooked lamp on pier two finally behaves. Peaceful enough to hear the tide breathe.", "tidy, warm, hushed", "quiet", "site"),
  ],

  // ---- 9. CITIZEN (warm, curious everyday neighbor) ----
  citizen_small: [
    E("citizen_small_0", "Citizen", "Early Settlement", "Oh, hey! Tiny little place still, isn't it? Nice knowing every neighbor by face while we still can, though.", "warm, neighborly, light", "happy", "site"),
    E("citizen_small_1", "Citizen", "Early Settlement", "Just moved in last week! Quiet after sunset, sure, but everyone waves and the morning bread smells heavenly.", "curious, friendly, warm", "happy", "site"),
    E("citizen_small_2", "Citizen", "Early Settlement", "Not a lot going on yet, just a few friendly lanes and river breeze. Honestly, I kind of love how cozy it feels.", "content, sweet, casual", "happy", "site"),
  ],
  citizen_town: [
    E("citizen_town_0", "Citizen", "Growing Town", "Oh, hi! Swear another row of houses pops up every time I blink. Keeps the corner stalls nice and lively, though.", "bright, neighborly, pleased", "happy", "site"),
    E("citizen_town_1", "Citizen", "Growing Town", "My cousins from upriver finally moved down last week. Fun having real crowds out shopping instead of just three sheep!", "warm, upbeat, chatty", "happy", "trade"),
    E("citizen_town_2", "Citizen", "Growing Town", "Walked past sawdust, hot crust, and fresh paint all on one block today. Feels like something big is waking up here.", "observant, cheerful, warm", "happy", "site"),
  ],
  citizen_port: [
    E("citizen_port_0", "Citizen", "Prospering Port", "Look at all those foreign sails stacked past the cranes! Crazy thinking we used to know every boat by its chipped hull.", "amazed, friendly, animated", "happy", "trade"),
    E("citizen_port_1", "Citizen", "Prospering Port", "Gulls yelling, wagons rumbling, spice smells drifting up the lane. Never a quiet minute near the quay now, and I love it.", "proud, warm, lively", "happy", "site"),
  ],
  citizen_metropolis: [
    E("citizen_metropolis_0", "Citizen", "Imperial Metropolis", "Wild, right? I still remember chasing chickens across this very corner when it was just muddy huts.", "nostalgic, warm, awed", "happy", "site"),
    E("citizen_metropolis_1", "Citizen", "Imperial Metropolis", "Oh, what a crowd today! My kids think every city on earth has gleaming domes and marble steps on every block.", "proud, smiling, neighborly", "happy", "site"),
    E("citizen_metropolis_2", "Citizen", "Imperial Metropolis", "You can't even see the end of the rooftops from the hill now. Warm stones, glowing lamps, and footsteps till midnight.", "fond, awed, gentle", "happy", "site"),
  ],

  // ---- 10. SIMULATION HOOKS (Solo vs Republic, Standing Charters, All-Agents-Sleeping) ----
  solo_run: [
    E("solo_run_0", "Citizen", "Solo Master", "Funny little setup, isn't it? Just one quiet hand running the whole show, yet somehow our morning loaves stay right on time.", "curious, warm, impressed", "steady", "policies"),
    E("solo_run_1", "Patrician", "Solo Master", "Mercifully quiet without twenty rival houses squabbling over marble lots. One refined vision does wonders for a skyline.", "refined, smug, serene", "steady", "site"),
    E("solo_run_2", "Merchant", "Solo Master", "One buyer, one rulebook, zero haggling circus across the bridge! Makes pricing cargo almost embarrassingly predictable.", "shrewd, breezy, amused", "steady", "policies"),
  ],
  republic_run: [
    E("republic_run_0", "Citizen", "Republic of Houses", "Twenty different houses fighting over every corner plot! Best free entertainment in town if you enjoy a little gossip.", "chatty, amused, lively", "happy", "signals"),
    E("republic_run_1", "Patrician", "Republic of Houses", "Oh, the vulgar bickering every time a terrace plot opens! Though I admit the competition keeps the stonework crisp.", "snobbish, wry, cultured", "happy", "signals"),
    E("republic_run_2", "Merchant", "Republic of Houses", "Twenty rival buyers means twenty wallets ready to outbid each other before lunch! Gods bless a crowded republic.", "fast, gleeful, shrewd", "happy", "site"),
  ],
  charters_auto: [
    E("charters_auto_0", "Citizen", "Standing Charters", "Half the ovens and harbor cranes just follow those standing charters now. Nobody even waits on the bell anymore.", "marveling, warm, casual", "happy", "policies"),
    E("charters_auto_1", "Porter", "Standing Charters", "At least the chalk board tells me where the sack goes before sunrise. Beats guessing and lugging it twice.", "sweaty, blunt, relieved", "steady", "policies"),
    E("charters_auto_2", "Merchant", "Standing Charters", "Clean charters keep goods moving on schedule, which keeps my margins dry. Zero surprise delays, I'll toast to that.", "brisk, shrewd, satisfied", "steady", "policies"),
  ],
  autopilot_walker: [
    E("autopilot_walker_0", "Citizen", "All Agents Sleeping", "Weirdest thing, everyone in the big halls went quiet weeks ago, yet our lane still runs smooth as fresh butter.", "hushed, curious, warm", "quiet", "policies"),
    E("autopilot_walker_1", "Citizen", "All Agents Sleeping", "Not a single decree pinned up since sunrise, and still the baker pulled warm crusts right at dawn.", "soft, puzzled, charmed", "quiet", "policies"),
    E("autopilot_walker_2", "Porter", "All Agents Sleeping", "Wait, the big folks upstairs stopped shouting orders? Could've fooled me, my back's still hauling the exact same sacks.", "blunt, deadpan, amused", "quiet", "trade"),
    E("autopilot_walker_3", "Guard", "All Agents Sleeping", "Upstairs halls are dead quiet. Good. Means nobody's inventing fresh patrol routes at dusk. Gate's still locked.", "clipped, gruff, calm", "quiet", "policies"),
  ],
  autopilot_cart: [
    E("autopilot_cart_0", "Wagon", "All Agents Sleeping", "No shouting foremen at the gate today, just the old charter and an open road to the warehouse. Lovely shift.", "dry, steady, relaxed", "quiet", "policies"),
    E("autopilot_cart_1", "Ox Cart", "All Agents Sleeping", "Councils went quiet weeks ago. My old ox didn't notice, he still knows every bridge stone by smell.", "earthy, wry, gentle", "quiet", "trade"),
  ],
  autopilot_ship: [
    E("autopilot_ship_0", "Trade Ship", "All Agents Sleeping", "Harbor desk's been silent as a grave, yet the crane still swings right on cue. Smoothest docking I've had all season.", "salty, calm, impressed", "quiet", "trade"),
    E("autopilot_ship_1", "Grain Ship", "All Agents Sleeping", "No fresh orders nailed to the piling, just clean tidewater and a neat tally left by the bollard. Fine by me.", "steady, weathered, quiet", "quiet", "trade"),
  ],

  // ---- 11. 24 LIVED-IN "GOVERNOR" LINES (exact indices [0..23] + {GOV_A}/{GOV_B} preserved!) ----
  governor_lines: [
    E("solo_outperforms_travellers", "Merchant", "Governor Praise", "Trust me, sailor talk doesn't lie. One smart Governor {GOV_A} turned a bigger profit here than ten shouting senates combined!", "fast, shrewd, enthusiastic", "happy", "site"),
    E("solo_outperforms_tide", "Caretaker", "Governor Praise", "Whole committees spend winter arguing over one chipped tile. Governor {GOV_A} quietly swept the whole harbor into order.", "soft, tidy, faintly smug", "happy", "site"),
    E("sleeping_gov_kilns", "Artisan", "Governor Sleeping", "Haven't caught Governor {GOV_A} peeking near the kiln all week. Just as well, my bricks cure cleaner when nobody hovers.", "prickly, exacting, wry", "quiet", "policies"),
    E("all_asleep_blessing", "Caretaker", "All Governors Sleeping", "Every Governor shuttered up and went quiet. Funny, though, not a single stray leaf left in the market and the bread still arrives.", "gentle, tidy, wondering", "quiet", "policies"),
    E("contested_citadel_gate", "Guard", "Gate Dispute", "Turned two bread carts back for Governor {GOV_A}. Governor {GOV_B} slipped wagons under the arch first. Not my circus.", "gruff, clipped, amused", "worried", "signals"),
    E("twenty_govs_crane", "Porter", "Crowded Harbor", "Twenty Governors screaming for one wharf crane! One more clay cart on this bridge and I'm dumping it straight in the drink.", "sweaty, loud, fed-up funny", "worried", "trade"),
    E("luxury_shortage_wine", "Patrician", "Wine Shortage", "Marble villas on every hill and not one drop of respectable wine! Does Governor {GOV_A} imagine we toast with rainwater?", "snobbish, silky, outraged", "worried", "trade"),
    E("wonder_mansion_rise", "Citizen", "House Rising", "My grandpa pulled weeds right where that Grand Mansion stands! Pretty wild what Governor {GOV_A} managed down our old block.", "warm, proud, neighborly", "happy", "site"),
    E("gov_charter_ink", "Courier", "Standing Charters", "Half my inkwells went dry! Since Governor {GOV_A} pinned those standing charters, carts move before I even lace my boots!", "breathless, brisk, amazed", "steady", "policies"),
    E("gov_sleeping_bread", "Porter", "Governor Sleeping", "No new stamp from Governor {GOV_A} since Tuesday, yet the baker still heaps hot loaves on my shoulders at dawn. Works for me.", "blunt, wry, easy", "quiet", "policies"),
    E("gov_rival_timber", "Merchant", "Rival Bid", "Governor {GOV_A} bid decent coin on cedar, then Governor {GOV_B} doubled it before the wax cooled! Glorious day to sell lumber!", "fast-talking, gleeful, sly", "happy", "signals"),
    E("gov_joint_bridge", "Citizen", "Shared Bridge", "Folks swear Governor {GOV_A} laid the west stones and Governor {GOV_B} paid for the arches. Nice seeing rivals agree on mortar!", "warm, chatty, wry", "happy", "signals"),
    E("gov_sleeping_lamps", "Caretaker", "Governor Sleeping", "Shutters stay drawn over at Governor {GOV_A}'s hall, yet every oil wick down to the quay still trims right on cue.", "hushed, fussy, pleased", "quiet", "policies"),
    E("gov_furniture_wait", "Patrician", "Furniture Shortage", "Governor {GOV_A} swore cedar chairs would arrive before noon. My poor guests are eyeing wine crates like proper stools.", "refined, horrified, dry wit", "worried", "policies"),
    E("gov_harbor_boom", "Sea Captain", "Port Boom", "Oi, tell Governor {GOV_A} we need two more berths by summer! Ships bob outside the lighthouse cursing the wait.", "salty, booming, bluff", "happy", "trade"),
    E("gov_gate_rumor", "Guard", "Gate Dispute", "North gate word: Governor {GOV_B} questioned a toll seal from Governor {GOV_A}. Both acted awfully polite beside the spears.", "gruff, deadpan, veteran", "steady", "signals"),
    E("gov_bakery_trust", "Artisan", "Standing Charters", "Credit where due, Governor {GOV_A} pinned down one clean oven schedule. Stopped three millers from wrecking my crust timing.", "exacting, blunt, pleased", "happy", "policies"),
    E("gov_granary_winter", "Farmer", "Full Granary", "Before Governor {GOV_A} raised that granary, one mean storm drowned half our wheat. Now I sleep clean through October gales.", "earthy, grateful, sturdy", "happy", "site"),
    E("gov_quiet_council", "Senator", "Governor Sleeping", "I strolled past Governor {GOV_A}'s portico after a marvelous lunch. Dead silence inside, yet somehow the treasury grew plumper.", "pompous, airy, puzzled", "quiet", "site"),
    E("gov_rival_wine", "Merchant", "Rival Trade", "Between us, wine from Governor {GOV_A} beats the southern cask twice over. Tell Governor {GOV_B} and I'll deny every word!", "fast, sly, friendly", "happy", "trade"),
    E("gov_villa_climb", "Citizen", "House Rising", "Remember the soggy huts along the canal? Governor {GOV_A} turned that muddy bend into bright white villas!", "warm, excited, proud", "happy", "site"),
    E("gov_crowded_forum", "Courier", "Crowded Forum", "Three seals from Governor {GOV_A}! Two gripes from Governor {GOV_B}! One pouch! Gotta bolt before my legs forget how!", "breathless, clipped, wry", "steady", "signals"),
    E("gov_alone_steady", "Patrician", "Solo Master", "Critics sniffed that one Governor could not manage every kiln and quay alone. Rather quiet along the portico now, wouldn't you say?", "snobbish, silky, smug", "happy", "site"),
    E("gov_dusk_peace", "Citizen", "Dusk Watch", "Ovens cooling, kids heading indoors, and Governor {GOV_A} kept another smooth day from the hilltop down to the quay.", "warm, gentle, content", "happy", "site"),
  ],

  // ---- 12. 6 MONUMENT SPECIALIST WALKERS + CHARIOTEER (unmistakable Roman archetypes!) ----
  spec_priest: [
    E("spec_priest_0", "Priest", "Marble Temple", "Easy, friend, step clear of that pigeon's shadow. Two crossed left since dawn, and Fortuna notices careless sandals.", "serene, gently cryptic, superstitious", "happy", "site"),
    E("spec_priest_1", "Priest", "Marble Temple", "Feel the breeze turning off the salt marsh? Good omen for quiet voyages, provided nobody spills grain before dusk.", "calm, mystical, warm", "steady", "site"),
  ],
  spec_actor: [
    E("spec_actor_0", "Actor", "Roman Theatre", "Hold there, traveler! Oh, the sunlight strikes your brow just like a doomed prince! Give me a tragic sigh, I am rehearsing!", "flamboyant, theatrical, delighted", "happy", "site"),
    E("spec_actor_1", "Actor", "Roman Theatre", "Just wandering this tiny stage of a town hunting for a worthy dramatic entrance! Alas, my wooden tragic mask vanished again!", "melodramatic, breezy, witty", "happy", "site"),
  ],
  spec_gladiator: [
    E("spec_gladiator_0", "Gladiator", "Colosseum", "Yeah, stare at the shoulder scar, earned it fair. Just need cold water before I strap on forty pounds of bronze and hear them roar.", "cocky, blunt, swaggering", "steady", "site"),
    E("spec_gladiator_1", "Gladiator", "Colosseum", "Mornings off the sand bore me stiff. Wake me when the gate lifts and ten thousand folks remember my name.", "bold, proud, arena-star", "happy", "site"),
  ],
  spec_bath_attendant: [
    E("spec_bath_attendant_0", "Bath Attendant", "Imperial Baths", "Oh honey, if these damp walls could talk! Half the council just wept into my lavender towels over a missing wine shipment.", "gossipy, sharp-tongued, sly", "happy", "signals"),
    E("spec_bath_attendant_1", "Bath Attendant", "Imperial Baths", "Eighty soggy patrician towels wrung out before noon! One more senator dumps his in the turquoise pool and I spill his secrets!", "exasperated, spicy, funny", "happy", "site"),
  ],
  spec_senator: [
    E("spec_senator_0", "Senator", "Palatine Forum", "Do walk along slowly with me. I slipped out of a dreadfully dull drainage committee. My portico gets divine light before lunch.", "pompous, lazy, dryly aristocratic", "happy", "site"),
    E("spec_senator_1", "Senator", "Palatine Forum", "Oh, exhausting morning, truly. I nodded twice during the culvert vote and now I simply must recover over figs and watered Falernian.", "self-important, languid, wry", "steady", "policies"),
  ],
  spec_sea_captain: [
    E("spec_sea_captain_0", "Sea Captain", "Grand Port", "Steady on the stones, landlubber! Beat a howling gale past the lighthouse just to pay dock duties for wine that tastes like bilge!", "salty, boastful, weathered", "happy", "trade"),
    E("spec_sea_captain_1", "Sea Captain", "Grand Port", "Seen waves taller than your forum roof, lad. Nice stone quay here, mind, though the customs clerk robs fiercer than pirates!", "bluff, nautical, gruff charm", "happy", "trade"),
  ],
  spec_charioteer: [
    E("spec_charioteer_0", "Charioteer", "Hippodrome", "Stand clear, my knees still hum! Hugged the obelisk turn so tight my outside wheel kissed air and the stands went wild!", "electric, cocky, bright", "happy", "site"),
    E("spec_charioteer_1", "Charioteer", "Hippodrome", "Spot a lucky blue silk ribbon? Four bays champing down the straight and I don't race without my charm. Crowd loves a winner!", "daring, swaggering, eager", "happy", "site"),
  ],

  // ---- 13. ORDER-OF-MAGNITUDE WONDERS (Owner Final Ladder: 1K -> 10B) ----
  wonders: {
    bridgeheadArch: E("wonder_arch", "Citizen", "Wonder: Triumphal Arch", "Oh, look at that shiny new arch! Makes our tiny little lane feel like a proper town worth boasting about, doesn't it?", "warm, delighted, proud", "happy", "site"),
    monumentTemple: E("wonder_temple", "Citizen", "Wonder: Marble Temple", "Walked past the Marble Temple this morning and even the grouchiest stonemasons were smiling up at those columns.", "bright, neighborly, pleased", "happy", "site"),
    monumentTheatre: E("wonder_theatre", "Citizen", "Wonder: Roman Theatre", "Grabbing a shady seat at the theatre early! Finally some decent entertainment around here before sunset.", "joyful, warm, playful", "happy", "site"),
    wonderImperialBaths: E("wonder_baths", "Patrician", "Wonder: Imperial Baths", "Ah, just left the Imperial Baths. Splendid steam, spotless gardens, and the absolute juiciest rumors in town.", "refined, smug, gossipy", "happy", "site"),
    wonderColosseum: E("wonder_colosseum", "Guard", "Wonder: Colosseum", "Roar from the Colosseum rattles my helmet three blocks off. Fine spectacle, sure, still glad I watch the quiet outer gate.", "gruff, clipped, wry", "happy", "site"),
    wonderPalatineForum: E("wonder_forum", "Patrician", "Wonder: Palatine Forum", "Do admire the Palatine Forum steps. Almost makes one forget how dreadfully muddy this hillside looked twenty years ago.", "stately, aristocratic, fond", "happy", "site"),
    wonderGrandPortus: E("wonder_grand_port", "Merchant", "Wonder: Grand Port", "Masts crammed edge to edge down at the Grand Port! Prices spin faster than gulls over fish guts, best season of my life!", "fast, gleeful, shrewd", "happy", "trade"),
    wonderCircusMaximus: E("wonder_hippodrome", "Merchant", "Wonder: Hippodrome", "Hippodrome race day drags half the coast straight to my stall! Honey cakes and blue ribbons sell out by noon!", "energetic, opportunistic, joyful", "happy", "site"),
  },

  // ---- 14. SHIP CLASSES (4) ----
  ship_fishing: [
    E("ship_fishing_0", "Fishing Boat", "Local Catch", "Decent haul past the breakwater, landlubber! Gulls tried robbing my finest mackerel, nearly lost a thumb swatting them off.", "salty, breezy, hearty", "happy", "trade"),
    E("ship_fishing_1", "Fishing Boat", "Local Catch", "Fog rolled thick as porridge off the cape, bless that lighthouse flame. Tucked in clean without scraping a single plank.", "weathered, relieved, warm", "happy", "site"),
    E("ship_fishing_2", "Fishing Boat", "Local Catch", "Nets hanging dry and baskets brimming. Time to tie off, hunt a hot bowl, and hear who got caught brawling at the quay.", "easygoing, salty, cheerful", "steady", "site"),
  ],
  ship_grain: [
    E("ship_grain_0", "Grain Ship", "Grain Cargo", "Belly packed heavy with river wheat, bound straight for the granary quay. Tide's steady and nobody eats without us.", "steady, weathered, proud", "steady", "trade"),
    E("ship_grain_1", "Grain Ship", "Grain Cargo", "Deep draft today, nearly kissed the mudbar coming in. Bakers snatch wheat faster than the harbor crane swings a sling.", "brisk, salty, earnest", "steady", "trade"),
    E("ship_grain_2", "Grain Ship", "Grain Cargo", "Tarred the canvas tight so river spray stays out. Dropping at pier two per the manifest, then I sleep till Tuesday.", "calm, practical, salty", "steady", "policies"),
  ],
  ship_trade: [
    E("ship_trade_0", "Trade Ship", "Trade Cargo", "Wine, linen, and stamped jars stowed dry below! Tell the rich hillside folks good silk costs extra when the south wind stalls.", "shrewd, nautical, boastful", "steady", "trade"),
    E("ship_trade_1", "Trade Ship", "Trade Cargo", "Wake those crane hands up! Hot sun ruins sweet vintage fast while harbor clerks fumble with my landing stamps.", "brisk, salty, impatient", "steady", "trade"),
    E("ship_trade_2", "Trade Ship", "Trade Cargo", "Every port down the coast begs for bricks bearing your town mark. Smart sailing pays twice when the cargo sells itself.", "confident, shrewd, friendly", "happy", "site"),
  ],
  ship_flagship: [
    E("ship_flagship_0", "Imperial Flagship", "Flagship", "Half the captains down south squinted through spray swearing no river port grew this grand. Wait till they see your stone moles.", "booming, salt-worn, proud", "happy", "site"),
    E("ship_flagship_1", "Imperial Flagship", "Flagship", "Gold trim and crimson canvas catching the gale! Still chuckle recalling when this bay held two leaky rowboats.", "grand, salty, pleased", "happy", "site"),
    E("ship_flagship_2", "Imperial Flagship", "Flagship", "Three coastal forts dipped their pennants as we blew past. Nothing beats pulling in with a stiff tide and fat coffers.", "stately, boastful, warm", "happy", "policies"),
  ],

  // ---- 15. ROAD VEHICLES (5) ----
  veh_handcart: [
    E("veh_handcart_0", "Handcart", "Small Delivery", "Mind the squeaky wheel, neighbor! Tiny cart shoots straight down narrow alleys no lumbering ox wagon dreams of squeezing into.", "nimble, cheeky, brisk", "steady", "trade"),
    E("veh_handcart_1", "Handcart", "Small Delivery", "Just one basket bound for the warehouse. Quick step, dry cobbles, zero bruised elbows today.", "lighthearted, hurried, easy", "steady", "trade"),
  ],
  veh_ox_cart: [
    E("veh_ox_cart_0", "Ox Cart", "Draft Haul", "Don't rush us, friend, old Barnaby hates sudden shouting. Knows every stone up to the granary better than the night watch.", "earthy, slow, warm", "steady", "trade"),
    E("veh_ox_cart_1", "Ox Cart", "Draft Haul", "Stacked high with honest kiln brick on oak planks. Give the horns room on the incline, we don't stop on a copper.", "blunt, rustic, sturdy", "steady", "trade"),
  ],
  veh_wagon: [
    E("veh_wagon_0", "Wagon", "Freight Haul", "Covered wagon straight for the warehouse. Keeps storm drips off the cloth and street grit off the bakery sacks.", "steady, gruff, practical", "steady", "trade"),
    E("veh_wagon_1", "Wagon", "Freight Haul", "Bless whoever laid flat paving along this stretch. Saved me a fortune in cracked rims and foul cursing.", "dry, satisfied, weathered", "steady", "trade"),
  ],
  veh_convoy: [
    E("veh_convoy_0", "Trade Convoy", "Linked Convoy", "Two linked wagons rolling under one crisp seal! Double the haul, half the time wasted arguing at the gate.", "fast, brisk, shrewd", "happy", "trade"),
    E("veh_convoy_1", "Trade Convoy", "Linked Convoy", "Moving freight district to district before dusk shuts the yards. Tight schedule, clean coin.", "upbeat, clipped, businesslike", "happy", "trade"),
  ],
  veh_caravan: [
    E("veh_caravan_0", "Imperial Caravan", "Flagship Convoy", "Step lively along the curb! Four bays and crimson pennants hauling prime cargo straight down the main avenue!", "proud, booming, grand", "happy", "trade"),
    E("veh_caravan_1", "Imperial Caravan", "Flagship Convoy", "Long dusty haul off the ridge roads, glad to hit smooth paving at last. Feels like rolling right into a capital.", "weathered, vibrant, warm", "happy", "trade"),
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
