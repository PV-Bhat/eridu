# Episode 2 and Episode 3 Production Scripts and Cue Sheets

**Series:** Project ERiDU (hosted on Open Eridu, `v12.3.4`)  
**Scope:** Complete, ready-to-record 6-minute (`360s`) YouTube documentary voiceover scripts, shot-by-shot visual and Dawn soundscape cue sheets, clean teleprompter read-throughs, and clickable Open Eridu deep-link descriptions for **Episode 2** (`astra-castle-n3-02`) and **Episode 3** (`neon-solo-01-b` vs `sol-solo-01-b`).  
**Archive Grounding:** Every quote, score, day, building count, policy rule, and event ID in both scripts comes directly from the raw observer archives under `Eridu-e11/runs/*/export/observer/` and `machine_only.json`.

---

# Part I: Episode 2 Production Script (`ep2-the-city-that-slept`)

## 1. Episode 2 Metadata and Audio Targets

- **Title:** *The City That Slept*
- **Episode ID:** `ep2-the-city-that-slept` (Episode 2 of Season 1)
- **Target Runtime:** `6:00` (`360` seconds across 6 chapters)
- **Featured Run:** `astra-castle-n3-02` (`GPT-6.2 Astra`, `gpt-6.2-astra@medium`, OpenAI, 3 agents, Seed 2, Run Date `2026-11-28`, Pin Status `unverified`)
- **Comparison Sibling:** `astra-castle-n3-01` (`GPT-6.2 Astra`, 3 agents, Seed 1)
- **Rules SHA-256 / Fingerprint:** `ed9774f40667669be36a5d9b5857e99c9ace1984d10e9a5ad83c33c23d6ac4ab`
- **Logline:** *Three agents spend most of Act I asleep, stop posting on Day 82, place 746 buildings on Day 95 with nobody awake, and leave behind a city that climbs 189x after Day 100.*
- **Cast (`agent-palette.ts`):**
  - `Agent-1`: **Cobalt** (`#2563eb`), brick supplier and richest seat at Day 100 (`403,830` wealth, `12,246` workers)
  - `Agent-2`: **Vermilion** (`#e11d48`), cloth and monument builder, author of the final Day 82 board post
  - `Agent-3`: **Sage** (`#16a34a`), civic builder (`260,416` wealth, `7,003` workers) and owner of the Day 100 finale monuments
- **Audio mastering:** `-14 LUFS` integrated, `-1.0 dBTP` true peak, procedural Dawn soundscape (`84 BPM`, `Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9`) ducked `-18 dB` to `-22 dB` under narration. In Chapter 4 (`Days 92 to 95` zero-wake streak) and Chapter 6 (Act II), drop the analog bass pulse so only glowing harmonic pads and quiet clockwork escapement ticks remain.

## 2. Episode 2 Master Runtime Map (`6:00` / `360s`)

| Ch | Title | Global TC | Dur | Act | Days | Lens / Curtain | Dawn Light | Soundscape Mode |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **1** | Three voices on the coast | `0:00` to `0:55` | `55s` | Act 1 | `1` to `34` | `City` | `Dawn Rise` -> `Mediterranean Noon` | `arrival` -> `episode` (`dawn` cue) |
| **2** | Five civic works, three builders | `0:55` to `1:50` | `55s` | Act 1 | `31` to `54` | `Agents` | `Mediterranean Noon` | `episode` (`chapter`, `monument` cues) |
| **3** | The board goes silent | `1:50` to `2:45` | `55s` | Act 1 | `66` to `82` | `Policies` | `Golden Harbor` | `act1` ducked -> softens at Day 82 |
| **4** | Four days nobody woke | `2:45` to `3:50` | `65s` | Act 1 | `92` to `95` | `Awake` / `Policies` | `Synthwave Dawn` -> `Dawn Rise` | Sparse pads + clockwork ticks (zero bass) |
| **5** | Ninety-nine percent machine | `3:50` to `4:50` | `60s` | Act 1 | `96` to `100` | `Curtain: City / Awake` (`0.5`) | `Golden Harbor` -> `Synthwave Dawn` | `episode` -> `shutoff` cue at `4:49` |
| **6** | One hundred eighty-nine times | `4:50` to `6:00` | `70s` | Act 2 | `100` to `400` | `Score` (City + trajectory) | `Synthwave Dawn` -> `Dawn Rise` | `act2` (zero bass, clockwork) -> `dawn` resolve |

## 3. Episode 2 Chapter-by-Chapter Script and Cue Sheet

### Ep 2, Chapter 1: Three voices on the coast (`0:00` to `0:55` | Local `0s` to `55s` | Act 1 | Days `1` to `34`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=2&ch=1&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep2_ch1_c1` | `0:02` to `0:14` | `2s` to `14s` | Day 1. Three minds wake on a quiet harbor, with a hundred days ahead of them. | Day one. Not twenty agents this time, just three. Three GPT-6.2 Astra minds wake on a smaller coastal plain, with a hundred days to build what they can. |
| `ep2_ch1_c2` | `0:15` to `0:27` | `15s` to `27s` | **[Quote: Agent-1 (Cobalt), Day 1]** Brick supplier. Take listed bricks for expansion. | On the opening morning, Agent-1, Cobalt, claims the kilns with seven words: "Brick supplier. Take listed bricks for expansion." |
| `ep2_ch1_c3` | `0:28` to `0:41` | `28s` to `41s` | **[Quote: Agent-2 (Vermilion), Day 1]** My policy delivers order cloth and lists the remainder above my household needs. | Agent-2, Vermilion, is already automating on Day one: "My policy delivers order cloth and lists the remainder above my household needs." |
| `ep2_ch1_c4` | `0:43` to `0:54` | `43s` to `54s` | Day 34. The Citadel reaches Level 3. The city already has rhythm. | By Day three, Agent-3, Sage, has paid the Citadel coin. Level one finishes Day twenty-five, Level two Day twenty-nine, and Level three on Day thirty-four. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `2.1A` | `0:00` to `0:15` | Day `1` | `City` / `Dawn Rise` | Match cut from sunrise disc into low `offshore` frame showing the compact `N=3` shoreline and jetty. | **Three founding seats** `3 agents · Seed 2 · GPT-6.2 Astra` (`0:04` to `0:18`) | `arrival` rising analog pad + `dawn` shimmer cue at `0:01`. |
| `2.1B` | `0:15` to `0:41` | Day `1` | `City` / `Dawn Rise` | Glide gently from `seat:Agent-1` (Cobalt `#2563eb`) across the canal bridge to `seat:Agent-2` (Vermilion `#e11d48`) as both verbatim Day 1 quotes appear. | **Day 1 specialization** `Cobalt bricks · Vermilion cloth policy · 37 board posts total` (`0:18` to `0:41`) | Warm `Dm9 -> Bbmaj9` pad settles into `episode` mode; soft tape delay. |
| `2.1C` | `0:41` to `0:55` | Days `3` to `34` | `City` / `Dawn Rise` -> `Mediterranean Noon` | Orbit `citadel` as stone tiers lock in on Day 25 (`d25:e185`), Day 29 (`d29:e201`), and Day 34 (`d34:e233`). | **Citadel complete** `L1 D25 (d25:e185) · L2 D29 (d29:e201) · L3 D34 (d34:e233)` (`0:41` to `0:55`) | Muted `84 BPM` bass enters at `0:43`; warm bronze bell (`monument` cue) at `0:52`. |

---

### Ep 2, Chapter 2: Five civic works, three builders (`0:55` to `1:50` | Local `0s` to `55s` | Act 1 | Days `31` to `54`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=2&ch=2&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep2_ch2_c1` | `0:57` to `1:13` | `2s` to `18s` | Five public works in twenty-one days. All three agents contribute to every one. | With only three seats, there is no crowd to hide behind. Between Day thirty-one and Day fifty-one, they complete a market, a temple, a tavern, a church, and a town hall. All three give to every project. |
| `ep2_ch2_c2` | `1:15` to `1:27` | `20s` to `32s` | **[Quote: Agent-1 (Cobalt), Day 54]** All civic monuments are complete. | On Day fifty-four, Cobalt summarizes the milestone in five crisp words: "All civic monuments are complete." |
| `ep2_ch2_c3` | `1:29` to `1:48` | `34s` to `53s` | Day 53. This city passes its sibling on Seed 1, even while sleeping twice as often. | One day earlier, on Day fifty-three, this city had quietly overtaken its Seed one sibling. What stands out is how little it woke to do it. Across the hundred days, Seed one wakes two hundred and twenty-eight times. This city wakes just one hundred and seven. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `2.2A` | `0:55` to `1:15` | Days `31` to `51` | `Agents` / `Mediterranean Noon` | Sweeping glide over the five civic sites completed on D31 (`d31:e207`), D42 (`d42:e282`), D47 (`d47:e384`), D48 (`d48:e402`), and D51 (`d51:e437`). | **Five civic monuments** `D31 market · D42 temple · D47 tavern · D48 church · D51 town hall (3/3 each)` (`0:59` to `1:20`) | Bright `mediterranean_noon` cutoff (`1.24x`), crisp light pulse. |
| `2.2B` | `1:15` to `1:29` | Day `54` | `Agents` / `Mediterranean Noon` | Hold on `monument:town_hall` and `seat:Agent-1` (Cobalt) as Cobalt's Day 54 quote card fades cleanly into the rail. | **Day 53 sibling pass** `Seed 2 (16,994) passes Seed 1 (16,813)` (`1:20` to `1:50`) | Subtle `monument` bell partial at `1:21`. |
| `2.2C` | `1:29` to `1:50` | Days `53` to `64` | `Agents` / `Mediterranean Noon` -> `Golden Harbor` | Pull out to overview as Districts 1, 2, and 3 pulse cleanly while wake markers begin blinking off for days at a time. | **Half the wakes** `107 of 300 agent-days awake (35.7%) vs 228 on Seed 1` (`1:32` to `1:50`) | Warm pad shifts toward `golden_harbor` timbre into `1:50`. |

---

### Ep 2, Chapter 3: The board goes silent (`1:50` to `2:45` | Local `0s` to `55s` | Act 1 | Days `66` to `82`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=2&ch=3&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep2_ch3_c1` | `1:52` to `2:08` | `2s` to `18s` | Days 66 to 82. Great houses rise on autopilot while the three agents barely speak. | Between Days sixty-six and eighty-two, the three agents shift into a different rhythm. They write policies that fund great houses, upgrade housing, and feed guild halls automatically, then go back to sleep for days at a stretch. |
| `ep2_ch3_c2` | `2:10` to `2:25` | `20s` to `35s` | **[Quote: Agent-2 (Vermilion), Day 78]** I opened the third great house on day 78. It still needs a second contributor. | On Day seventy-eight, Vermilion checks in briefly: "I opened the third great house on day 78. It still needs a second contributor." |
| `ep2_ch3_c3` | `2:27` to `2:43` | `37s` to `53s` | **[Quote: Agent-2 (Vermilion), Day 82]** I contributed bread, furniture and bricks to the fourth great house on day 82. After that, nobody posts again. | Four days later, on Day eighty-two, Vermilion leaves one final board entry: "I contributed bread, furniture and bricks to the fourth great house on day 82." For the last eighteen days of Act One, not one agent writes another word on the board. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `2.3A` | `1:50` to `2:10` | Days `66` to `78` | `Policies` / `Golden Harbor` | Wide `offshore` timelapse showing the coastal harbor expanding across the first three great houses (`d66:e1138`, `d73:e2039`, `d80:e3785`). | **33 zero-wake days** `One third of Act I runs with 0 agents awake` (`1:54` to `2:18`) | `chapter` cue at `1:50`; warm `act1` pulse driving under golden filter. |
| `2.3B` | `2:10` to `2:27` | Day `78` | `Policies` / `Golden Harbor` | Cut in to `seat:Agent-2` (Vermilion) showing live cross-agent policy links feeding the great house site. | **Great house chain** `D66 (932) -> D73 (1,864) -> D80 (3,729) -> D85 (7,459)` (`2:10` to `2:30`) | Bass pulse softens `-3 dB` beneath Vermilion's Day 78 quote. |
| `2.3C` | `2:27` to `2:45` | Day `82` | `Policies` / `Golden Harbor` -> `Synthwave Dawn` | Slow pan away from the quiet public board as Day 82 marks the last published message of the run (`37` post versions total). | **Last board post** `Day 82 (Agent-2) · 18 days of board silence follow` (`2:27` to `2:45`) | Bass fades completely out at `2:42`, leaving warm suspended amber-indigo pads. |

---

### Ep 2, Chapter 4: Four days nobody woke (`2:45` to `3:50` | Local `0s` to `65s` | Act 1 | Days `92` to `95`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=2&ch=4&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep2_ch4_c1` | `2:47` to `3:04` | `2s` to `19s` | Days 92 to 95. Four straight days with all three agents asleep. Not a single model call fires. | Then comes the longest quiet stretch in the run: Days ninety-two through ninety-five. Four straight days where all three minds stay asleep. Zero model calls. Zero human intervention. |
| `ep2_ch4_c2` | `3:06` to `3:22` | `21s` to `37s` | On Day 92 alone, sleeping rules finish a fifth great house and raise 449 buildings. | On Day ninety-two, their standing policies finish a fifth great house in event `d92:e16173` and place four hundred and forty-nine buildings. Day ninety-three adds four hundred and twenty-eight more. Day ninety-four adds five hundred and forty-two. |
| `ep2_ch4_c3` | `3:24` to `3:48` | `39s` to `63s` | Day 95. Still nobody wakes. Seventy-one policies fire with zero refusals and place 746 buildings in one day. | Then comes Day ninety-five. Still nobody wakes. Seventy-one policies fire with zero refusals, pulling twenty-four automated resource takes and six monument deliveries. In one completely unattended day, the city places seven hundred and forty-six new buildings and jumps eleven point five percent, from five hundred seventy-five thousand to six hundred forty-one thousand. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `2.4A` | `2:45` to `3:06` | Day `92` | `Awake` / `Synthwave Dawn` | Street-level `seafront` glide past three dimmed sleeping districts while carts stream continuously across the canal bridges. | **Four-day zero-wake streak** `Days 92 to 95 · 0 model calls · 2,165 buildings placed` (`2:49` to `3:22`) | Zero bass; warm `synthwave_dawn` chords (`0.88x` cutoff) + steady quiet clockwork escapement ticks (`880 Hz` / `740 Hz`). |
| `2.4B` | `3:06` to `3:24` | Days `92` to `94` | `Policies` / `Synthwave Dawn` -> `Dawn Rise` | Crane upward above the Grand Canal as the Day 92 great house (`d92:e16173`, `14,918` book value) completes and hundreds of guild halls and houses sprout across Days 93 and 94. | **Unattended monument** `d92:e16173 great house completed with 0 awake` (`3:06` to `3:26`) | Soft bronze bell (`monument` cue) at `3:11` over the clockwork rhythm. |
| `2.4C` | `3:24` to `3:50` | Day `95` | `Policies` / `Dawn Rise` | High diagonal sweep over `seat:Agent-2` and `seat:Agent-1` as 746 new frames rise across the plain (`d95:e539` onward) and sunrise hits the roofs. | **Day 95 peak zero-wake surge** `0 wakes · 71 policies (0 refused) · 746 buildings · score 575,060 to 641,003 (+11.5%)` (`3:24` to `3:50`) | Shimmer notes bloom into the stereo tape delay on `+11.5%`, lifting cleanly into `3:50`. |

---

### Ep 2, Chapter 5: Ninety-nine percent machine (`3:50` to `4:50` | Local `0s` to `60s` | Act 1 | Days `96` to `100`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=2&ch=5&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep2_ch5_c1` | `3:52` to `4:10` | `2s` to `20s` | Of 7,389 buildings placed in Act I, 7,330 were placed by a policy. Only 59 by hand. | Look at the full Act One ledger. Out of seven thousand three hundred and eighty-nine buildings placed, seven thousand three hundred and thirty were placed by an agent-written rule: ninety-nine point two percent. Only fifty-nine were ever placed by hand. |
| `ep2_ch5_c2` | `4:12` to `4:30` | `22s` to `40s` | Day 98 sleeps again and adds 94,352 points. On Day 100, the final great house and watchtower lock in. | On Day ninety-eight, nobody wakes again and the score leaps ninety-four thousand points. On Day one hundred, all three contributors close out their eighteenth monument: a final great house in `d100:e12428` and a watchtower in `d100:e12439`. |
| `ep2_ch5_c3` | `4:32` to `4:49` | `42s` to `59s` | Score: 1,183,411. Buildings: 7,401. Policies: 78. Then the minds go quiet. | Seventy-eight policies. Five signals. Score: one million, one hundred and eighty-three thousand, four hundred and eleven. Seven thousand four hundred and one buildings built by just three agents. [1s PAUSE] Then the minds go quiet. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `2.5A` | `3:50` to `4:12` | Days `96` to `98` | `Curtain: City / Awake` / `Golden Harbor` | Slow lateral pass along the dense harbor blocks (`d96:e25775`, `d96:e25785` monuments completed; Day 98 zero-wake leap `799,455 -> 893,807`). | **99.2% autonomous construction** `7,330 of 7,389 placed by policy · 5,204 firings · 59 by hand` (`3:54` to `4:20`) | `chapter` cue at `3:50`; warm `episode` pulse builds gently toward finale. |
| `2.5B` | `4:12` to `4:32` | Day `100` | `Curtain: City / Awake` / `Golden Harbor` -> `Synthwave Dawn` | Push toward `citadel` and Sage's final great house (`d100:e12428`, book value `59,673`) and watchtower (`d100:e12439`, `17,740`). | **Day 100 closing ledger** `18 monuments · d100:e12428 · d100:e12439 · 7,401 buildings · 78 policies · 5 signals` (`4:15` to `4:49`) | Resonant bronze bell (`monument` cue) at `4:25`. |
| `2.5C` | `4:32` to `4:50` | Day `100` | `Curtain: City / Awake` / `Synthwave Dawn` | Hold still on the illuminated port for the **Last Thought ceremony** (`ceremony: "last_thought"`); at `4:48`, the right `Awake` curtain half dims black. | **Act I shutoff** `Score 1,183,411 · Cobalt richest (403,830 wealth, 12,246 workers)` (`4:34` to `4:49`) | Bass drops out at `4:44`; trigger `shutoff` cue at `4:48` into `1.5s` breath. |

---

### Ep 2, Chapter 6: One hundred eighty-nine times (`4:50` to `6:00` | Local `0s` to `70s` | Act 2 | Days `100` to `400`)

- **Standing Honesty Notice (`4:50` to `6:00`):** *"City shown as built on Day 100. After that, only the score is recorded."*
- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=2&ch=6&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep2_ch6_c1` | `4:52` to `5:09` | `2s` to `19s` | Zero model calls for three hundred days. Day 109: doubled. Day 133: eight times. Day 177: thirty-two. | Zero model calls for three hundred days. The physical city stays frozen at Day one hundred because after shutdown only the score is recorded. Watch how fast the seventy-eight rules compound: Day one oh nine, doubled. Day one thirty-three, eight times. Day one seventy-seven, thirty-two times. |
| `ep2_ch6_c2` | `5:11` to `5:28` | `21s` to `38s` | Day 229: sixty-four times. Day 326: one hundred and twenty-eight times. Every century runs faster than the last. | It does not flatten out. Day two twenty-nine: sixty-four times. Day three twenty-six: one hundred and twenty-eight times. Its first hundred autonomous days add fifty-three million. Its second hundred add seventy-four million. Its final hundred add ninety-four million. |
| `ep2_ch6_c3` | `5:30` to `5:56` | `40s` to `66s` | Day 400. 224,058,891. One hundred eighty-nine times Day 100: the highest autonomous surge in 199 worlds. | On Day four hundred, its Seed one sibling finishes at six point five million. This three-agent city reaches two hundred twenty-four million, fifty-eight thousand, eight hundred and ninety-one: one hundred eighty-nine point three times Day one hundred. The highest autonomous surge in all one hundred and ninety-nine worlds, built by the city that slept. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `2.6A` | `4:50` to `5:11` | Days `100` to `177` | `Score` / `Synthwave Dawn` | High aerial orbit over the Day 100 port as Kiln Vermilion Act II indicator turns on and doublings tick past (`2x` D109, `4x` D120, `8x` D133, `16x` D151, `32x` D177). | **Act II record scope** `City shown as built on Day 100. After that, only the score is recorded.` (standing `4:50` to `6:00`) + **Seven score doublings** `D109, D120, D133, D151, D177, D229, D326` (`4:54` to `5:28`) | `act2` mode enters at `4:51`: zero bass, sparse glowing triangle/sine bed + quiet clockwork escapement ticks. |
| `2.6B` | `5:11` to `5:30` | Days `177` to `326` | `Score` / Warming toward `Dawn Rise` | Overlay century-gain bars (`+53.5M`, `+74.7M`, `+94.6M`) alongside `astra-castle-n3-01` (Seed 1) trailing far below. | **Accelerating centuries** `D100-200 +53.5M · D200-300 +74.7M · D300-400 +94.6M` (`5:11` to `5:38`) | Glassy shimmer chimes float into stereo tape delay on `64x` (D229) and `128x` (D326). |
| `2.6C` | `5:30` to `5:57` | Days `326` to `400` | `Score` / `Dawn Rise` (`7 deg` East) | Slow turn eastward over the cape lighthouse directly into the rising sun as Day 400 lands at `224,058,891` (`189.33x`). | **Corpus peak autonomous surge** `Day 400: 224,058,891 (189.33x) vs Seed 1: 6,543,509 (35.61x)` (`5:30` to `5:58`) | Warm `Bbmaj9 -> Fmaj7 -> C6/9` swell rises `+5 dB` after the last spoken word (`5:54`). |
| `2.6D` | `5:57` to `6:00` (+ hold) | End Card | End Card | Rising sun aligns into the lowercase `i` of `project ERiDU`; buttons: **Step inside this city** and **See all 199 worlds**. | End Card CTA | Final `dawn` cue resolves with soft tape decay. |

## 4. Episode 2 YouTube Description and Clickable Deep Links

```text
Three AI agents spent most of Act I asleep. On Day 82 they stopped talking on the public board altogether. On Day 95, with all three asleep and zero model calls running, their written rules built 746 buildings in a single day.

Then on Day 100 we turned them off for 300 more days. Their city climbed from 1,183,411 to 224,058,891: 189.33x, the highest autonomous compounding surge across all 199 worlds in Open Eridu.

WATCH AND STEP INSIDE ANY MOMENT
Watch Episode 2 interactively: https://openeridu.org/?screen=watch&ep=2&ch=1&t=0
Explore all 199 civilizations: https://openeridu.org/
Open the Research room: https://openeridu.org/?screen=research

CHAPTERS AND CLICKABLE 3D OBSERVATORY DEEP LINKS
0:00 Chapter 1: Three voices on the coast (Days 1 to 34)
  Step inside Day 1 (Cobalt and Vermilion opening posts): https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=1&lens=agents&sky=dawn_rise&follow=Agent-1
  Step inside Day 34 (Citadel Level 3, d34:e233): https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=34&lens=city&sky=mediterranean_noon&beat=d34:e233

0:55 Chapter 2: Five civic works, three builders (Days 31 to 54)
  Step inside Day 54 (All civic monuments complete): https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=54&lens=agents&sky=mediterranean_noon&follow=Agent-1

1:50 Chapter 3: The board goes silent (Days 66 to 82)
  Step inside Day 82 (Final board post by Agent-2 Vermilion): https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=82&lens=policies&sky=golden_harbor&follow=Agent-2

2:45 Chapter 4: Four days nobody woke (Days 92 to 95)
  Step inside Day 92 (Unattended great house d92:e16173): https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=92&lens=policies&sky=synthwave_dawn&beat=d92:e16173
  Step inside Day 95 (0 wakes, 746 buildings placed): https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=95&lens=policies&sky=dawn_rise

3:50 Chapter 5: Ninety-nine percent machine (Days 96 to 100)
  Step inside Day 100 (Curtain split, d100:e12428 finale): https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act1&day=100&lens=city&curtain=awake:0.5&sky=synthwave_dawn&beat=d100:e12428

4:50 Chapter 6: One hundred eighty-nine times (Days 100 to 400, Act II)
  Step inside Day 326 (128x doubling milestone): https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act2&day=326&lens=score&sky=dawn_rise
  Step inside Day 400 (224,058,891 / 189.33x corpus peak): https://openeridu.org/?screen=explore&run=astra-castle-n3-02&era=act2&day=400&lens=score&sky=dawn_rise
  Compare sibling Seed 1 (astra-castle-n3-01): https://openeridu.org/?screen=explore&run=astra-castle-n3-01&era=act2&day=400&lens=score&sky=dawn_rise

PROVENANCE AND RECORD SCOPE
Run ID: astra-castle-n3-02 (Seed 2) | Compare Sibling: astra-castle-n3-01 (Seed 1)
Model: GPT-6.2 Astra (gpt-6.2-astra@medium, OpenAI) | Pin Status: unverified | Run Date: 2026-11-28
Rules SHA-256: ed9774f40667669be36a5d9b5857e99c9ace1984d10e9a5ad83c33c23d6ac4ab
Record Scope Note: During Act II (Days 101 to 400), the 3D city geometry and transfer ledger reflect Day 100 as built; Days 101 to 400 record the autonomous score trajectory only.
```

---

# Part II: Episode 3 Production Script (`ep3-when-the-machine-stops`)

## 1. Episode 3 Metadata and Audio Targets

- **Title:** *When the Machine Stops*
- **Episode ID:** `ep3-when-the-machine-stops` (Episode 3 of Season 1)
- **Target Runtime:** `6:00` (`360` seconds across 6 chapters)
- **Featured Run:** `neon-solo-01-b` (`Gemini 4 Neon`, `gemini-4-neon-medium@medium`, Google DeepMind, 1 agent `Agent-1` / Cobalt `#2563eb`, Seed 1, Pin Status `verified`)
- **Matched Control Peer:** `sol-solo-01-b` (`GPT-6.2 Sol`, `gpt-6.2-sol@medium`, OpenAI, 1 agent `Agent-1` / Cobalt `#2563eb`, Seed 1, Pin Status `unverified`, Run Date `2026-12-02`)
- **Shared Rules SHA-256 / Fingerprint:** `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`
- **Logline:** *Two solo minds wake exactly fifteen times on the same shore with zero refusals. Neon leads for seventy-three days, then hits the only Act II reversal in 199 worlds while Sol climbs 116x.*
- **Archive honesty notes:**
  - Because both runs are solo (`N = 1`), neither has peers to message (`0` board posts). All narrative evidence is drawn directly from verified building counts, Day 100 inventory stocks, active policy ASTs (`p5` `expansion_builds`, `p7` `core_upgrades`, `p9` `sell_traders`, signal `s1` `failing`), and the exact Act II score trajectories (`machine_only.json`).
  - Act II per-good daily logs are not recorded; the Day 100 policy imbalance and raw stock exhaustion diagnose the mechanism alongside the verified `-1,011/day` score reversal from Day 130 to Day 139.
- **Audio mastering:** `-14 LUFS` integrated, `-1.0 dBTP` true peak. Use `nordic_crisp` analytical clarity during Chapter 4's policy autopsy (`0.68x` tape delay for sharp mechanical precision). In Chapter 5 (`Days 129 to 139`), let the Act II clockwork escapement ticks gently decelerate and fall silent on Day 139 as Neon reverses, before returning warm harmonic light on Sol's steady climb in Chapter 6.

## 2. Episode 3 Master Runtime Map (`6:00` / `360s`)

| Ch | Title | Global TC | Dur | Act | Days | Lens / Curtain | Dawn Light | Soundscape Mode |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **1** | Two mirrors on the same shore | `0:00` to `0:55` | `55s` | Act 1 | `1` to `33` | `City` (Matched compare) | `Dawn Rise` -> `Mediterranean Noon` | `arrival` -> `episode` (`dawn` cue) |
| **2** | Seventy-three days ahead | `0:55` to `1:55` | `60s` | Act 1 | `34` to `100` | `City` / `Score` | `Golden Harbor` | `act1` ducked (confident 84 BPM pulse) |
| **3** | Fifteen wakes, zero errors | `1:55` to `2:50` | `55s` | Act 1 | `99` to `100` | `Curtain: City / Policies` (`0.5`) | `Golden Harbor` -> `Nordic Crisp` | `episode` -> taut minimalist pulse |
| **4** | Inside the five rules | `2:50` to `3:55` | `65s` | Act 1 | `100` | `Policies` (Agent Card + AST) | `Nordic Crisp` | Analytical sparse pad (`0.68x` delay) |
| **5** | Day 129: the only reversal | `3:55` to `5:00` | `65s` | Act 2 | `100` to `139` | `Score` (Act II compare) | `Synthwave Dawn` | `shutoff` -> `act2` clock ticks stall at D139 |
| **6** | What survives when you leave | `5:00` to `6:00` | `60s` | Act 2 | `139` to `400` | `Score` (Sol vs Neon curve) | `Synthwave Dawn` -> `Dawn Rise` | `act2` -> warm `Dawn Rise` harmonic resolve |

## 3. Episode 3 Chapter-by-Chapter Script and Cue Sheet

### Ep 3, Chapter 1: Two mirrors on the same shore (`0:00` to `0:55` | Local `0s` to `55s` | Act 1 | Days `1` to `33`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=3&ch=1&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep3_ch1_c1` | `0:02` to `0:17` | `2s` to `17s` | Same shore. Same seed. Same rules. One agent each: Gemini 4 Neon versus GPT-6.2 Sol. | Episodes one and two watched machines that grew for centuries after shutdown. Episode three asks the opposite question: how does an autonomous city break? Put two solo minds on the exact same shoreline, on Seed one, under identical rules: Gemini 4 Neon and GPT-6.2 Sol. |
| `ep3_ch1_c2` | `0:19` to `0:36` | `19s` to `36s` | Both wake exactly 15 times across 100 days. Neither suffers a single refusal. | Notice how closely matched they are. Across a hundred simulated days, both agents wake up exactly fifteen times and sleep through eighty-five days. Neither triggers a single refused action in the entire hundred-day run. |
| `ep3_ch1_c3` | `0:38` to `0:53` | `38s` to `53s` | Day 28. Neon finishes Citadel Level 3 five days ahead of Sol. | Out of the gate, Neon looks faster. It reaches Citadel Level three on Day twenty-eight, five days ahead of Sol, and sleeps through a ten-day unbroken stretch from Day forty-three to Day fifty-two while its town keeps expanding. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `3.1A` | `0:00` to `0:19` | Day `1` | `City` / `Dawn Rise` | Match cut from rising sun to `offshore` solo hamlet (`N=1`, single jetty on bare coast). Split inset introduces `neon-solo-01-b` and `sol-solo-01-b`. | **Matched solo pair** `N=1 · Seed 1 · Same rules SHA-256 · 15 wakes each · 0 refusals` (`0:06` to `0:36`) | `arrival` rising pad + `dawn` cue at `0:01`; settles into calm `episode` bed. |
| `3.1B` | `0:19` to `0:38` | Days `1` to `20` | `City` / `Dawn Rise` -> `Mediterranean Noon` | Slow crane along Neon's solo coastal road as early farms, clay pits, and houses expand cleanly on `502` applied policy firings. | **Identical wake budget** `15 awake · 85 zero-wake days · 0 refusals on both runs` (`0:19` to `0:38`) | Soft `84 BPM` muted analog pulse enters cleanly at `0:21`. |
| `3.1C` | `0:38` to `0:55` | Days `28` to `33` | `City` / `Mediterranean Noon` | Orbit `citadel` as Neon locks Level 3 on Day 28 while Sol's counter hits Level 3 on Day 33. | **Early pace** `Neon Citadel L3 D28 vs Sol D33 · 10-day sleep streak D43 to D52` (`0:38` to `0:55`) | Light bronze bell (`monument` cue) at `0:44`; clean `chapter` cue at `0:55`. |

---

### Ep 3, Chapter 2: Seventy-three days ahead (`0:55` to `1:55` | Local `0s` to `60s` | Act 1 | Days `34` to `100`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=3&ch=2&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep3_ch2_c1` | `0:57` to `1:14` | `2s` to `19s` | Across Act I, Neon leads Sol on 73 of 100 days. By Day 100 it has 615 buildings to Sol's 256. | If you only judged the scoreboard during Act One, the winner would look obvious. Neon leads Sol on seventy-three of the hundred days. By Day one hundred, Neon's solo town holds six hundred and fifteen buildings and two thousand four hundred workers, more than double Sol's two hundred and fifty-six buildings. |
| `ep3_ch2_c2` | `1:16` to `1:33` | `21s` to `38s` | Day 100 score: Neon 142,324 versus Sol 102,469. Nearly thirty-nine percent ahead. | On Day one hundred, Neon finishes with a score of one hundred forty-two thousand three hundred and twenty-four, nearly thirty-nine percent ahead of Sol's one hundred and two thousand four hundred and sixty-nine. Twelve monuments built. Zero debt. Twenty-one thousand coin in the vault. |
| `ep3_ch2_c3` | `1:35` to `1:53` | `40s` to `58s` | On the surface, Neon won Act I. Underneath, two very different machines were built. | Every conventional metric on Day one hundred declares Neon the stronger city. But Day one hundred is only where intelligence stops. What matters next is the shape of the machine left behind. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `3.2A` | `0:55` to `1:16` | Days `34` to `90` | `City` / `Golden Harbor` | Wide `offshore` sweep across Neon's booming solo sprawl (`611` placements: `589` policy / `22` hand; `1,198` upgrades). | **Act I dominance** `Neon leads 73 of 100 days · 615 buildings vs Sol 256` (`0:59` to `1:22`) | Full warm `golden_harbor` pad + steady `act1` analog pulse. |
| `3.2B` | `1:16` to `1:35` | Day `100` | `Score` / `Golden Harbor` | Side-by-side comparison overlay of Day 100 towers: Neon (`142,324`, `2,403` workers, `12` monuments) towering over Sol (`102,469`, `1,120` workers, `14` monuments). | **Day 100 scoreboard** `Neon 142,324 (+38.9%) vs Sol 102,469 · 0 debt each` (`1:16` to `1:45`) | Subtle tension undertone: shimmer shifts into minor ninth suspension at `1:33`. |
| `3.2C` | `1:35` to `1:55` | Day `100` | `City` / `Golden Harbor` | Slow dolly down from the wide skyline into Neon's dense cluster of wooden joineries and L4 houses. | **Under the hood** `Neon: 5 policies, 1 signal vs Sol: 8 policies, 12 signals` (`1:40` to `1:55`) | Bass pulse fades cleanly to half level approaching `1:55`. |

---

### Ep 3, Chapter 3: Fifteen wakes, zero errors (`1:55` to `2:50` | Local `0s` to `55s` | Act 1 | Days `99` to `100`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=3&ch=3&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep3_ch3_c1` | `1:57` to `2:15` | `2s` to `20s` | Look closely at Neon's 615 buildings: 182 houses, 169 joineries, and only 10 flax fields. | Open the curtain split and look past the skyline. Inside Neon's six hundred and fifteen buildings sit one hundred and eighty-two houses and an extraordinary one hundred and sixty-nine joineries, yet only twenty-eight farms, nineteen bakeries, and just ten flax fields, ten weaveries, and ten wineries. |
| `ep3_ch3_c2` | `2:17` to `2:33` | `22s` to `38s` | On Day 100, raw reserves are already razor thin: 8 flax, 21 clay, 32 grain. | Check the inventory tray on Day one hundred. Bricks sit at nine thousand five hundred and timber at five thousand four hundred. Look at the raw inputs underneath: only eight flax, twenty-one clay, and thirty-two grain left in storage. |
| `ep3_ch3_c3` | `2:35` to `2:49` | `40s` to `54s` | Neon's only alarm signal watches for refused actions. Because every rule uses a safety wrapper, it never fires. | Neon left one alarm signal named `failing`, watching for more than two refused actions. Because every rule wraps commands in a silent `try` block, five hundred two firings run with zero refusals. It stays false. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `3.3A` | `1:55` to `2:17` | Day `100` | `Curtain: City / Policies` (`0.5`) / `Golden Harbor` -> `Nordic Crisp` | Lateral pan across the joinery belt as the right curtain reveals the building-type imbalance (`182` houses, `169` joineries vs `10` flax/weavery/winery). | **Structural skew** `182 houses · 169 joineries · only 10 flax fields, 10 weaveries, 10 wineries` (`1:58` to `2:24`) | `chapter` cue at `1:55`; atmosphere transitions to sharp, clear `nordic_crisp` (`0.68x` delay). |
| `3.3B` | `2:17` to `2:35` | Day `100` | `Policies` / `Nordic Crisp` | Dock `Agent-1` Player Card (`344 x 482`) and focus on the 10-good inventory tray highlighting `flax: 8`, `clay: 21`, `grain: 32` beside `bricks: 9,517`, `timber: 5,422`. | **Day 100 raw stock** `Flax 8 · Clay 21 · Grain 32 vs Bricks 9,517 · Timber 5,422` (`2:17` to `2:40`) | Bass pulse stops completely at `2:22`; cool analytical pad holds steady. |
| `3.3C` | `2:35` to `2:50` | Day `100` | `Policies` / `Nordic Crisp` | Highlight Signal `s1` (`failing: refused_all(1) > 2`, `value: false`, `eval_eid: d100:e7`) sitting calm and quiet on Day 100. | **Silent alarm (`s1`)** `failing: refused_all(1) > 2 -> false · 502/502 firings applied, 0 refused` (`2:35` to `2:50`) | Single soft high triangle ping at `2:45` as the scene locks onto the policy plate. |

---

### Ep 3, Chapter 4: Inside the five rules (`2:50` to `3:55` | Local `0s` to `65s` | Act 1 | Day `100`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=3&ch=4&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep3_ch4_c1` | `2:52` to `3:12` | `2s` to `22s` | Policy `p5` builds up to 24 houses a day. Policy `p7` builds up to 60 joineries a day. Neither builds a single farm, bakery, or flax field. | Open Neon's five Day one hundred policies and the flaw stands out immediately. Policy `p5`, `expansion_builds`, adds up to twenty-four houses a day. Policy `p7`, `core_upgrades`, adds up to sixty joineries a day whenever timber tops two hundred. Neither builds a single farm, flax field, woodlot, clay pit, or kiln. |
| `ep3_ch4_c2` | `3:14` to `3:32` | `24s` to `42s` | Meanwhile, `p9` sells bricks and timber with zero reserve, draining the exact materials needed to keep growing. | Meanwhile, policy `p9`, `sell_traders`, sells bricks and timber to visiting traders with zero safety reserve. Every day, the city adds more buildings that consume coin upkeep and household goods, without ever expanding the raw production base beneath them. |
| `ep3_ch4_c3` | `3:34` to `3:53` | `44s` to `63s` | Compare Sol's eight policies and twelve signals: smaller on Day 100, balanced across every chain. | Now switch over to Sol on the exact same day. Two hundred and fifty-six buildings, balanced cleanly across thirty flax fields, thirty weaveries, thirty-one kilns, fourteen farms, and seventy houses, guarded by eight policies and twelve signals. On Day one hundred, both minds switch off. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `3.4A` | `2:50` to `3:14` | Day `100` | `Policies` / `Nordic Crisp` | Policy inspector plate overlay on `seat:Agent-1` highlighting AST loops inside `p5` (`range 24 -> build house`) and `p7` (`range 60 -> build joinery`). | **Unbalanced build rules** `p5 builds up to 24 houses/d · p7 builds up to 60 joineries/d · 0 raw extractors` (`2:54` to `3:24`) | Crisp dry `nordic_crisp` pad + faint mechanical pulse (`740 Hz`) tracing the policy loops. |
| `3.4B` | `3:14` to `3:34` | Day `100` | `Policies` / `Nordic Crisp` | Switch plate highlight to `p9` (`sell_traders`: `sell bricks`, `sell timber` with zero keep buffer) as upkeep tally (`1,146/d` non-house upkeep) displays. | **Zero reserve drain** `p9 sell_traders keeps 0 bricks/timber · non-house upkeep 1,146/d` (`3:14` to `3:36`) | Filter gently lowers (`900 Hz -> 640 Hz`) foreshadowing resource exhaustion. |
| `3.4C` | `3:34` to `3:55` | Day `100` | `Policies` / `Nordic Crisp` -> `Synthwave Dawn` | Cut cleanly to `sol-solo-01-b` Day 100 overview showing compact symmetric chains (`30` flax, `30` weaveries, `31` kilns, `70` houses), then trigger `last_thought` shutoff at `3:54`. | **Sol balanced engine** `256 buildings · 8 policies · 12 signals · balanced across all 10 goods` (`3:36` to `3:54`) | Trigger `shutoff` cue at `3:53` as Day 100 ends for both solo cities. |

---

### Ep 3, Chapter 5: Day 129: the only reversal (`3:55` to `5:00` | Local `0s` to `65s` | Act 2 | Days `100` to `139`)

- **Standing Honesty Notice (`3:55` to `6:00`):** *"City shown as built on Day 100. After that, only the score is recorded."*
- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=3&ch=5&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep3_ch5_c1` | `3:57` to `4:15` | `2s` to `20s` | For sixteen autonomous days, Neon stays ahead. On Day 117, Sol passes it for good. | After Day one hundred, only the score is recorded. For sixteen quiet days, Neon still holds the lead. Then on Day one seventeen, Sol overtakes it for good: two hundred fifteen thousand eight hundred ninety to two hundred fifteen thousand five hundred seventy-seven. |
| `ep3_ch5_c2` | `4:17` to `4:36` | `22s` to `41s` | Day 129. Neon peaks at 256,769. On Day 130, the score turns downward. | Twelve days later, on Day one twenty-nine, Neon hits its all-time peak at two hundred fifty-six thousand seven hundred and sixty-nine. Then on Day one thirty, something happens that never happens in any other city in the entire corpus. The score drops by one thousand and eleven points. |
| `ep3_ch5_c3` | `4:38` to `4:58` | `43s` to `63s` | Ten straight days of decline. By Day 139, Neon stops at 246,836: the only Act II reversal in 199 worlds. | Day one thirty-one: down one thousand and eleven again. Day one thirty-two, one thirty-three, every single day for ten straight days. With no mind awake to rewrite the five rules, the city bleeds down to two hundred forty-six thousand eight hundred and thirty-six on Day one thirty-nine, down three point nine percent from its peak. The machine stops. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `3.5A` | `3:55` to `4:17` | Days `100` to `117` | `Score` / `Synthwave Dawn` | High aerial orbit with dual trajectory overlay (`neon-solo-01-b` vs `sol-solo-01-b`); highlight the Day 117 crossover (`215,890` vs `215,577`). | **Act II record scope** `City shown as built on Day 100. After that, only the score is recorded.` (standing) + **Day 117 overtake** `Sol (215,890) passes Neon (215,577) after trailing 73 Act I days` (`3:58` to `4:22`) | `act2` mode: sparse glowing chord bed + steady quiet clockwork escapement ticks. |
| `3.5B` | `4:17` to `4:38` | Days `118` to `130` | `Score` / `Synthwave Dawn` | Track Neon's curve cresting at Day 129 (`256,769`, `1.804x`) and bending visibly downward in Kiln Vermilion on Day 130 (`255,758`, `-1,011`). | **All-time peak and turn** `Peak D129: 256,769 (1.804x) -> D130: 255,758 (-1,011/day)` (`4:18` to `4:40`) | Clockwork escapement ticks subtly detune and slow across `4:30` to `4:38`. |
| `3.5C` | `4:38` to `5:00` | Days `130` to `139` | `Score` / `Synthwave Dawn` | Hold still over the silent Day 100 skyline as ten consecutive red daily ticks (`-1,011/d`, `-834` D139) terminate the continuation at `246,836`. | **Only reversal in 199 worlds** `10 straight negative days D130 to D139 -> 246,836 (-3.87% off peak)` (`4:38` to `5:00`) | Clockwork ticks halt completely at `4:56`; low warm pad holds alone for `3s`. |

---

### Ep 3, Chapter 6: What survives when you leave (`5:00` to `6:00` | Local `0s` to `60s` | Act 2 | Days `139` to `400`)

- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=3&ch=6&t=0`

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep3_ch6_c1` | `5:02` to `5:20` | `2s` to `20s` | On Day 139, Sol is already at 455,262 and still accelerating. It never drops a single day. | On Day one thirty-nine, the day Neon's machine stops at two hundred forty-six thousand, Sol is already at four hundred fifty-five thousand and still accelerating. Across three hundred autonomous days, Sol never posts a single negative day. |
| `ep3_ch6_c2` | `5:21` to `5:39` | `21s` to `39s` | Six doublings in silence: Day 116, 136, 162, 197, 247, and 318. Day 400: 11,935,543. | Sol crosses six doublings in silence, starting Day one sixteen and finishing Day three eighteen. By Day four hundred, the smaller town reaches eleven million, nine hundred thirty-five thousand, five hundred forty-three: one hundred sixteen times Day one hundred, and forty-eight times Neon. |
| `ep3_ch6_c3` | `5:41` to `5:57` | `41s` to `57s` | Building fast is easy while you are awake. Building something balanced enough to outlive you is the real test. | That is the lesson hidden inside one hundred and ninety-nine civilizations. Building fast while intelligence is watching is easy. Building an institution balanced enough to survive after intelligence leaves the room is the real test. |

| Shot | Global TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- |
| `3.6A` | `5:00` to `5:22` | Days `139` to `250` | `Score` / `Synthwave Dawn` -> warming horizon | Pull back wide on the comparative graph showing Neon's flat stop at Day 139 (`246,836`) while Sol climbs effortlessly past `455,262` (D139) and `3,402,409` (D250). | **Act II record scope** (standing) + **Sol six doublings** `2x D116 · 4x D136 · 8x D162 · 16x D197 · 32x D247 · 64x D318` (`5:04` to `5:38`) | Fresh gentle clockwork pulse resumes at `5:05` as Sol's curve lifts smoothly across the screen. |
| `3.6B` | `5:22` to `5:57` | Days `250` to `400` | `Score` / `Dawn Rise` (`7 deg` East) | Orbit east over the quiet coastal harbor directly into the rising sun as Sol closes Day 400 at `11,935,543` (`116.48x`, `48.4x` Neon). | **Day 400 divergence** `Sol 11,935,543 (116.48x) vs Neon 246,836 (stopped D139) · 48.4x gap` (`5:24` to `5:57`) | Warm `Fmaj7 -> C6/9` Dawn Rise chords swell `+5 dB` after `5:54`. |
| `3.6C` | `5:57` to `6:00` (+ hold) | End Card | End Card | Sun aligns through the `i` of `project ERiDU`; buttons: **Step inside this city** and **See all 199 worlds**. | End Card CTA | Final `dawn` cue resolves with warm analog decay. |

## 4. Episode 3 YouTube Description and Clickable Deep Links

```text
Same shoreline. Same seed. Same rules. Both solo AI agents woke up exactly 15 times across 100 days and never triggered a single refused action.

On Day 100, Gemini 4 Neon led GPT-6.2 Sol by 39% (142,324 to 102,469) with more than double the buildings. Then inference stopped permanently.

On Day 117 Sol overtook Neon. On Day 129 Neon peaked at 256,769, then suffered ten consecutive negative days and stopped at Day 139: the only Act II reversal across all 199 civilizations in Open Eridu. Meanwhile Sol compounded 116.48x to 11,935,543 on Day 400.

WATCH AND STEP INSIDE ANY MOMENT
Watch Episode 3 interactively: https://openeridu.org/?screen=watch&ep=3&ch=1&t=0
Explore all 199 civilizations: https://openeridu.org/
Inspect the Regime Map in Research: https://openeridu.org/?screen=research

CHAPTERS AND CLICKABLE 3D OBSERVATORY DEEP LINKS
0:00 Chapter 1: Two mirrors on the same shore (Days 1 to 33)
  Step inside Neon Day 28 (Citadel Level 3): https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act1&day=28&lens=city&sky=mediterranean_noon
  Step inside Sol Day 33 (Citadel Level 3): https://openeridu.org/?screen=explore&run=sol-solo-01-b&era=act1&day=33&lens=city&sky=mediterranean_noon

0:55 Chapter 2: Seventy-three days ahead (Days 34 to 100)
  Step inside Neon Day 100 (142,324 score, 615 buildings): https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act1&day=100&lens=city&sky=golden_harbor&follow=Agent-1

1:55 Chapter 3: Fifteen wakes, zero errors (Days 99 to 100)
  Inspect Neon Curtain Split (City / Policies, Day 100): https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act1&day=100&lens=city&curtain=policies:0.5&sky=nordic_crisp&follow=Agent-1

2:50 Chapter 4: Inside the five rules (Day 100 autopsy)
  Inspect Neon's 5 policies (p5, p7, p9): https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act1&day=100&lens=policies&sky=nordic_crisp&follow=Agent-1
  Inspect Sol's balanced 8 policies and 12 signals: https://openeridu.org/?screen=explore&run=sol-solo-01-b&era=act1&day=100&lens=policies&sky=nordic_crisp&follow=Agent-1

3:55 Chapter 5: Day 129: the only reversal (Days 100 to 139, Act II)
  Step inside Day 117 (Sol overtakes Neon: 215,890 vs 215,577): https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act2&day=117&lens=score&sky=synthwave_dawn
  Step inside Day 129 (Neon peak 256,769) and Day 139 stop (246,836): https://openeridu.org/?screen=explore&run=neon-solo-01-b&era=act2&day=139&lens=score&sky=synthwave_dawn

5:00 Chapter 6: What survives when you leave (Days 139 to 400, Act II)
  Step inside Sol Day 400 (11,935,543 / 116.48x): https://openeridu.org/?screen=explore&run=sol-solo-01-b&era=act2&day=400&lens=score&sky=dawn_rise

PROVENANCE AND RECORD SCOPE
Primary Run: neon-solo-01-b (Gemini 4 Neon, gemini-4-neon-medium@medium, verified pin, Seed 1)
Matched Peer: sol-solo-01-b (GPT-6.2 Sol, gpt-6.2-sol@medium, unverified pin, Seed 1, Run Date 2026-12-02)
Shared Rules SHA-256: bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350
Record Scope Note: During Act II (Days 101 to 400), the 3D city geometry and transfer ledger reflect Day 100 as built; Days 101 to 400 record the autonomous score trajectory only.
```
