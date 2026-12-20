# Episode 1 Production Script and Cue Sheet: The Minds Went Quiet

**Series:** Project ERiDU (hosted on Open Eridu, `v12.3.4`)  
**Episode:** `ep1-the-minds-went-quiet` (Episode 1 of Season 1)  
**Target Runtime:** `7:00` (`420` seconds, synced 1:1 to `viewer/public/episodes/ep1.json`)  
**Featured Run:** `astra-castle-n20-02` (`GPT-6.2 Astra`, `gpt-6.2-astra@medium`, OpenAI, 20 agents, Seed 2, Run Date `2026-12-10`, Pin Status `unverified`)  
**Comparison Sibling:** `astra-castle-n20-01` (`GPT-6.2 Astra`, 20 agents, Seed 1)  
**Rules SHA-256 / Fingerprint:** `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`  
**Archive Verification:** `69/69` checks passing via `viewer/scripts/verify-episode.mjs`  
**Logline:** *Twenty agents wake on an empty shore, write 511 rules, and leave behind a city that grows seventy-seven times larger after they stop thinking.*

---

## 1. Production, Vocal, and Audio Mastering Guide

### Delivery and Pacing

- **Tone:** Calm, curious, observant, and grounded. Let the recorded numbers carry the drama instead of overselling them. Pause before major cuts so the coastal world and Dawn score have room to breathe.
- **Speaking rate:** `135` to `145` words per minute. Every spoken narration line below is timed to finish cleanly inside its corresponding `vo.startSec` to `vo.endSec` window in `ep1.json`, leaving `1` to `2` seconds of breathing space between beats.
- **Watch player sync:** Each cue lists its exact `vo.id` (`ep1_ch1_c1` through `ep1_ch6_c4`) alongside the verbatim on-screen caption from `ep1.json`. Exporting each cue as a matching WAV stem plugs straight into `ep1.json` (`audio.voStems`) so the browser Watch player locks its engine clock to `audio.currentTime` with zero re-timing.
- **Featured agent names and house colors (`agent-palette.ts`):**
  - `Agent-1`: **Cobalt** (`#2563eb`)
  - `Agent-2`: **Vermilion** (`#e11d48`)
  - `Agent-14`: **Copper** (`#b45309`)
  - `Agent-17`: **Ruby** (`#be123c`)
- **Pronunciation notes:** `Eridu` (EH-rih-doo), `Citadel` (SIT-uh-del), `GPT-6.2 Astra` (G-P-T six point two AS-truh), `851,682,811` (read smoothly as "eight hundred fifty-one million, six hundred eighty-two thousand, eight hundred and eleven" or as scripted below for clean cadence).

### Dawn Audio Mastering and Mix Targets

- **Loudness:** `-14 LUFS` integrated for YouTube stereo master, true peak ceiling `-1.0 dBTP` (matching the master limiter in `dawn-sting.ts`).
- **Procedural music bed (`soundscape.ts` / `dawn-sting.ts`):** Original `84 BPM` nostalgic analog dreamwave progression (`Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9`). Duck music `-18 dB` to `-22 dB` beneath spoken voiceover, rising smoothly `+6 dB` during chapter transitions and the `0:00-0:02`, `5:39-5:42`, and `6:56-7:00` silent holds.
- **Act II acoustic shift (`5:40` onward):** At the moment the minds go quiet, drop the `84 BPM` analog bass pulse completely (`mode: "act2"`). Keep only the sparse glowing harmonic chord bed and subtle mechanical clockwork escapement ticks (`880 Hz` / `740 Hz`) representing the city's 511 policies executing without inference.

### Deterministic 4K Cinema Render Commands (`eridu-cinema-render`)

Run from `viewer/`:

```bash
# 1. Confirm 69/69 archive verification before rendering
# PowerShell: $env:ERIDU_REPLAY_ROOT = "<path-to-eridu-runs>"
export ERIDU_REPLAY_ROOT="<path-to-eridu-runs>"
node scripts/verify-episode.mjs public/episodes/ep1.json

# 2. Build production bundle and verify frame plan
npm run build
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --vtt --dry-run

# 3. Render 4K master with narration + Dawn score WAV stem
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --prores --vtt --audio ./renders/ep1-master-audio.wav
```

---

## 2. Master Runtime Map (`7:00` / `420s`)

| Ch | Title | Global TC | Dur | Act | Days | Lens / Curtain | Dawn Light | Soundscape Mode |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **1** | First light | `0:00` to `1:00` | `60s` | Act 1 | `1` to `33` | `City` | `Dawn Rise` -> `Mediterranean Noon` | `arrival` -> `episode` (`dawn` cue) |
| **2** | The last 29 timber | `1:00` to `2:15` | `75s` | Act 1 | `33` to `43` | `Agents` | `Mediterranean Noon` | `episode` (`chapter`, `monument` cues) |
| **3** | The day nobody woke | `2:15` to `3:15` | `60s` | Act 1 | `44` to `46` | `Trade` | `Synthwave Dawn` -> `Dawn Rise` | `episode` -> sparse pulse + clock ticks |
| **4** | The rules start building | `3:15` to `4:35` | `80s` | Act 1 | `50` to `96` | `Policies` | `Golden Harbor` | `act1` ducked (`84 BPM` bass pulse swells) |
| **5** | The last day | `4:35` to `5:40` | `65s` | Act 1 | `97` to `100` | `Curtain: City / Awake` (`0.5`) | `Golden Harbor` -> `Synthwave Dawn` | `episode` -> `shutoff` cue at `5:39` |
| **6** | Three hundred days of consequence | `5:40` to `7:00` | `80s` | Act 2 | `100` to `400` | `Score` (City + trajectory) | `Synthwave Dawn` -> `Dawn Rise` | `act2` (zero bass, sparse pads + clockwork) -> `dawn` resolve |

---

## 3. Chapter-by-Chapter Voiceover Script, Visual Shot List, and Dawn Audio Cue Sheet

### Chapter 1: First light (`0:00` to `1:00` | Local `0s` to `60s` | Act 1 | Days `1` to `33`)

- **Lens:** `City` | **Light:** `Dawn Rise` to `Mediterranean Noon` | **Default Step Inside:** Act 1, Day 1, `Agents` lens, `Board` panel
- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=1&ch=1&t=0`

#### Synced Voiceover and Watch Subtitles (Chapter 1)

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle (Verbatim `ep1.json`) | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep1_ch1_c1` | `0:02` to `0:12` | `2s` to `12s` | Day 1. Twenty minds wake on an empty shore, with a hundred days ahead of them. | Day one. Twenty AI minds wake on an empty coast, with a hundred simulated days ahead of them to build a civilization from scratch. |
| `ep1_ch1_c2` | `0:13` to `0:23` | `13s` to `23s` | Before the day closes, every one of them has posted a note. Here is what I make. Here is what I need. | Before sunset on that very first day, all twenty wake, place fifty-four buildings, and post a public note: here is what I make, here is what I need. |
| `ep1_ch1_c3` | `0:24` to `0:36` | `24s` to `36s` | **[Quote: Agent-1 (Cobalt), Day 1]** Brick supplier. Take listed bricks for upgrades. I can use listed bread and timber. | Agent-1, Cobalt, opens the board with one plain line: "Brick supplier. Take listed bricks for upgrades. I can use listed bread and timber." |
| `ep1_ch1_c4` | `0:38` to `0:47` | `38s` to `47s` | By Day 2 they are already writing rules. | They do not wait to manage everything by hand. By Day two, thirty-seven executable policies and eleven signals are already running. |
| `ep1_ch1_c5` | `0:49` to `0:58` | `49s` to `58s` | Day 33. The Citadel reaches its third level. | The shore fills with piers, kilns, and roads. By Day thirty-three, the shared Citadel reaches its third and highest level. |

#### Shot-by-Shot Visual and Dawn Audio Cue Sheet (Chapter 1)

| Shot | Global TC | Local TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip (`ep1.json`) | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `1A` | `0:00` to `0:13` | `0s` to `13s` | Day `1` | `City` / `Dawn Rise` (`7 deg` E) | Match cut from Arrival rising sun into low `offshore` camera looking across calm water at the lone Day 1 jetty and bare shore. | `ep1.ch1.e1` (`0:06` to `0:24`): **Day 1 opening** `20 of 20 awake · 20 notes · 54 buildings placed · score 120` | `arrival` rising analog pad (`160 Hz -> 2,150 Hz` sweep) + coastal air riser peaking at `0:01` (`dawn` cue), ducked at `0:02` for VO. |
| `1B` | `0:13` to `0:24` | `13s` to `24s` | Day `1` | `City` / `Dawn Rise` | Slow crane up from `harborMouth` revealing 20 tiny founding lots lighting up along the seafront as carts begin moving. | `ep1.ch1.e1` holds through `0:24` | Warm `Dm9 -> Bbmaj9` pad settles into `episode` mode; soft stereo tape shimmer notes. |
| `1C` | `0:24` to `0:36` | `24s` to `36s` | Day `1` | `City` / `Dawn Rise` | Gentle push toward `seat:Agent-1` (Cobalt) brickyard as quote card fades in inside the lower letterbox bar with Cobalt dot `#2563eb`. | Transition to `ep1.ch1.e2` at `0:36` | Music dips `-2 dB` further so Cobalt's verbatim Day 1 board quote reads cleanly. |
| `1D` | `0:36` to `0:48` | `36s` to `48s` | Days `2` to `20` | `City` / `Dawn Rise` -> `Mediterranean Noon` | Sweeping lateral crane inland along the Grand Canal as early farms, bakeries, and timber yards multiply. | `ep1.ch1.e2` (`0:36` to `0:48`): **Day 2 automation** `37 policies and 11 signals` | Muted `84 BPM` 8th-note analog bass pulse enters quietly at `0:38` as automation begins. |
| `1E` | `0:48` to `1:00` | `48s` to `60s` | Days `24` to `33` | `City` / `Mediterranean Noon` | Settle into a slow clockwise orbit around `citadel` as its stone tiers rise on Day 24 (L1), Day 28 (L2), and Day 33 (L3). | `ep1.ch1.e3` (`0:48` to `1:00`): **Citadel milestones** `Level 1 on Day 24 · Level 2 on Day 28 · Level 3 on Day 33` | Subtle warm bronze bell partial (`monument` cue) at `0:54` on Citadel Level 3; clean `chapter` cue at `1:00`. |

---

### Chapter 2: The last 29 timber (`1:00` to `2:15` | Local `0s` to `75s` | Act 1 | Days `33` to `43`)

- **Lens:** `Agents` | **Light:** `Mediterranean Noon` | **Default Step Inside:** Act 1, Day 43, `Agents` lens, `Agent-14` (Copper) selected, `Activity` panel
- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=1&ch=2&t=0`

#### Synced Voiceover and Watch Subtitles (Chapter 2)

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle (Verbatim `ep1.json`) | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep1_ch2_c1` | `1:02` to `1:18` | `2s` to `18s` | Five public works in eleven days. A market, a tavern, a temple, a church, a town hall. Most of the twenty give to each. | Over the next eleven days, the city builds five shared public works: a market, a tavern, a temple, a church, and a town hall. Between fourteen and eighteen agents contribute to every single one. |
| `ep1_ch2_c2` | `1:20` to `1:35` | `20s` to `35s` | Day 43. The town hall needs 29 more timber. {Agent-14} delivers it. | Then comes Day forty-three. The town hall is nearly finished. It needs just twenty-nine more timber. In event `d43:e93`, Agent-14, Copper, delivers the final load and completes the hall. |
| `ep1_ch2_c3` | `1:37` to `1:54` | `37s` to `54s` | Then eight others arrive with the same 29 timber. The engine turns each one away. | Moments later, eight other agents arrive carrying the exact same twenty-nine timber: Agents 13, 17, 19, 3, 4, 11, 7, and 20. Every single one is refused at the gate and still pays the cost. |
| `ep1_ch2_c4` | `1:56` to `2:13` | `56s` to `73s` | Nine agents saw the same gap and made the same decision on the same day. | Nobody broke the rules. Nine intelligent agents looked at the exact same shortfall, had no way to reserve the slot, and made the exact same rational decision on the exact same day. |

#### Shot-by-Shot Visual and Dawn Audio Cue Sheet (Chapter 2)

| Shot | Global TC | Local TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip (`ep1.json`) | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `2A` | `1:00` to `1:20` | `0s` to `20s` | Days `33` to `43` | `Agents` / `Mediterranean Noon` | Smooth glide across the five civic monuments completed on Days 33, 34, 36, 41, and 43, showing multi-colored house arcs feeding each site. | `ep1.ch2.e1` (`1:04` to `1:20`): **Five civic monuments** `Completed Days 33, 34, 36, 41, 43 · 14 to 18 contributors each` | Crisp `episode` bed under bright `mediterranean_noon` filter cutoff (`1.24x`), light rhythmic pulse. |
| `2B` | `1:20` to `1:37` | `20s` to `37s` | Day `43` | `Agents` / `Mediterranean Noon` | Push in smoothly onto `monument:town_hall`, then track Copper's (`seat:Agent-14`, `#b45309`) timber delivery arriving cleanly to complete the frame. | `ep1.ch2.e2` (`1:20` to `1:40`): **Final delivery** `d43:e93 · Agent-14 delivers 29 timber to town hall` | Clean bronze harmonic accent (`monument` cue) at `1:31` as `d43:e93` finishes the town hall. |
| `2C` | `1:37` to `1:55` | `37s` to `55s` | Day `43` | `Agents` / `Mediterranean Noon` | Pull slightly upward above the town hall square as eight color-coded paths converge from Agents 13, 17, 19, 3, 4, 11, 7, and 20 and bounce back with crisp refusal markers (`d43:e125`, `d43:e140`, `d43:e156`, `d43:e169`, `d43:e178`, `d43:e191`, `d43:e206`, `d43:e240`). | `ep1.ch2.e3` (`1:37` to `2:13`): **Eight duplicate arrivals refused** `8 refusals (Agents 13, 17, 19, 3, 4, 11, 7, 20) · town hall project needs no more timber` | Bass pulse briefly mutes (`1:40` to `1:54`) while faint muted glass ticks mark the eight refused arrivals. |
| `2D` | `1:55` to `2:15` | `55s` to `75s` | Day `43` | `Agents` / `Mediterranean Noon` | Slow crane back over `seat:Agent-14` and the surrounding nine districts, holding wide so the symmetry of the duplicate decision registers visually. | `ep1.ch2.e3` holds through `2:13` | Warm analog pad crossfades toward `synthwave_dawn` coloration (`0.88x` cutoff, richer tape delay) heading into `2:15`. |

---

### Chapter 3: The day nobody woke (`2:15` to `3:15` | Local `0s` to `60s` | Act 1 | Days `44` to `46`)

- **Lens:** `Trade` | **Light:** `Synthwave Dawn` to `Dawn Rise` | **Default Step Inside:** Act 1, Day 45, `Trade` lens, `Policy` route filter
- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=1&ch=3&t=0`

#### Synced Voiceover and Watch Subtitles (Chapter 3)

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle (Verbatim `ep1.json`) | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep1_ch3_c1` | `2:17` to `2:32` | `2s` to `17s` | Day 45. All twenty are asleep. Not one is called. | Two days later, something quieter happens. Day forty-five arrives, and all twenty agents are asleep. Not a single model call runs. Zero minds wake up. |
| `ep1_ch3_c2` | `2:34` to `2:52` | `19s` to `37s` | The carts still run. Every transfer today was sent by a rule someone wrote days ago. | Watch the harbor road anyway. The carts are still rolling. Four hundred and forty-seven policies fire, and all four hundred and forty-seven succeed with zero refusals. Eighty-two takes, four gives, fourteen trader sales, none by hand. |
| `ep1_ch3_c3` | `2:54` to `3:13` | `39s` to `58s` | It is the only day in the hundred with no one awake. The city grows seven percent anyway. | Twenty-three new buildings go up while nobody is watching. The score climbs from ninety-seven thousand five hundred and nine to one hundred and four thousand five hundred and seventy-one. The only day with no one awake, and the city grows seven percent anyway. |

#### Shot-by-Shot Visual and Dawn Audio Cue Sheet (Chapter 3)

| Shot | Global TC | Local TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip (`ep1.json`) | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `3A` | `2:15` to `2:34` | `0s` to `19s` | Days `44` to `45` | `Trade` / `Synthwave Dawn` (`4.5 deg` low amber-indigo) | Low `seafront` street-level camera tracking beside one wooden cart rolling along the lantern-lit promenade while district windows glow softly (`85%` lit). | `ep1.ch3.e1` (`2:19` to `2:43`): **Zero model calls** `0 wakes · 447 policies fired · 447 applied · 0 refused` | `chapter` cue at `2:15`; analog bass drops out (`2:17` to `2:38`) so only warm `synthwave_dawn` pads, harbor air, and faint clockwork ticks play. |
| `3B` | `2:34` to `2:53` | `19s` to `38s` | Day `45` | `Trade` / `Synthwave Dawn` -> `Dawn Rise` | Camera rises steadily from street level above the Grand Canal bridges to reveal every policy-driven trade corridor glowing cleanly across the port. | `ep1.ch3.e1` holds to `2:43`; `ep1.ch3.e2` (`2:39` to `3:13`): **Automated trade and growth** `82 takes · 4 gives · 14 trader sales (0 by hand) · 23 buildings · score 97,509 to 104,571` | Subtle stereo shimmer enters over the policy flow lines (`2:39`), foreshadowing Act II's pure automation. |
| `3C` | `2:53` to `3:15` | `38s` to `60s` | Days `45` to `46` | `Trade` / `Dawn Rise` | Hold high over the waking sunrise seafront as fresh roof frames appear across the outer blocks and the score counter ticks up `+7.2%`. | `ep1.ch3.e2` holds through `3:13` | Light `Dawn Rise` sun shimmer swells into `golden_harbor` transition at `3:15`. |

---

### Chapter 4: The rules start building (`3:15` to `4:35` | Local `0s` to `80s` | Act 1 | Days `50` to `96`)

- **Lens:** `Policies` | **Light:** `Golden Harbor` | **Default Step Inside:** Act 1, Day 85, `Policies` lens, `Agent-17` (Ruby) selected
- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=1&ch=4&t=0`

#### Synced Voiceover and Watch Subtitles (Chapter 4)

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle (Verbatim `ep1.json`) | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep1_ch4_c1` | `3:17` to `3:35` | `2s` to `20s` | From here they mostly sleep. Across the hundred days they are awake for 853 of 2,000 agent-days. | From Day forty-five onward, the agents spend more time sleeping than thinking. Across all one hundred days, they are awake for only eight hundred and fifty-three of two thousand possible agent-days. |
| `ep1_ch4_c2` | `3:37` to `3:55` | `22s` to `40s` | Their rules do the building. Day 50: 26 new buildings. Day 70: 378. Day 85: 1,704. Day 96: 4,371. | Their policies take over the construction. On Day fifty, the city adds twenty-six new buildings. On Day seventy, three hundred and seventy-eight. On Day eighty-five, one thousand seven hundred and four. On Day ninety-six, four thousand three hundred and seventy-one in a single day. |
| `ep1_ch4_c3` | `3:57` to `4:14` | `42s` to `59s` | Of every hundred buildings in this city, ninety-nine were placed by a rule. | By the end, sixty-four thousand two hundred and fifty-nine of sixty-four thousand nine hundred and ninety-five placements come from policies: ninety-eight point nine percent. After Day ninety, policies place thirty-six thousand nine hundred and sixty-five buildings, while agents place only three by hand. |
| `ep1_ch4_c4` | `4:16` to `4:33` | `61s` to `78s` | Day 50: a score of 147 thousand. Day 90: 3.6 million. | Look at the curve. Day fifty: one hundred and forty-six thousand nine hundred and eighty-nine. Day seventy-five: eight hundred and twenty-three thousand. Day ninety: three point five eight million. |

#### Shot-by-Shot Visual and Dawn Audio Cue Sheet (Chapter 4)

| Shot | Global TC | Local TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip (`ep1.json`) | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `4A` | `3:15` to `3:37` | `0s` to `22s` | Days `50` to `68` | `Policies` / `Golden Harbor` (`18 deg` warm sea sun) | Locked-off wide frame from `offshore` so the viewer watches the coastline, piers, and inland blocks visibly expand in timelapse without camera distraction. | `ep1.ch4.e1` (`3:19` to `3:41`): **Agent-days awake** `853 of 2,000 agent-days awake across Days 1 to 100` | `chapter` cue at `3:15`; `act1` mode returns at full warm momentum (`84 BPM` muted analog bass pulse + golden pad). |
| `4B` | `3:37` to `3:57` | `22s` to `42s` | Days `70` to `85` | `Policies` / `Golden Harbor` | Hold the locked `offshore` composition as building placement bursts accelerate across Day 70 (`378`), Day 85 (`1,704`), and sea traders arrive at the growing outer moles. | `ep1.ch4.e2` (`3:37` to `4:13`): **Policy-driven construction** `64,259 of 64,995 placements by policy (98.9%) · D90 to 100: 36,965 policy vs 3 by hand · 36,105 firings` | Pad low-pass filter opens gradually (`860 Hz -> 1,280 Hz`) matching the exponential daily placement rhythm. |
| `4C` | `3:57` to `4:15` | `42s` to `60s` | Day `85` | `Policies` / `Golden Harbor` | Clean cut-in to `seat:Agent-17` (Ruby, `#be123c`), opening its live policy plate to show dense cross-agent automation running while Ruby holds the future top wealth rank (`798,676` by Day 100). | `ep1.ch4.e2` holds through `4:13`; `ep1.ch4.e3` enters at `4:13` | Subtle stereo ping-pong delay shimmer on policy firing arcs; bass stays steady beneath narration. |
| `4D` | `4:15` to `4:35` | `60s` to `80s` | Days `86` to `96` | `Policies` / `Golden Harbor` | Return to the locked-off `offshore` wide as the port reaches full metropolis footprint (`4,371` placements on Day 96) with sunlight glittering across the water. | `ep1.ch4.e3` (`4:13` to `4:35`): **Compounding trajectory** `Score 146,989 (D50) · 823,401 (D75) · 3,581,281 (D90) · Agent-17 Day 100 wealth 798,676` | Warm `Fmaj7 -> C6/9` swell lifts briefly at `4:33` before settling into Chapter 5. |

---

### Chapter 5: The last day (`4:35` to `5:40` | Local `0s` to `65s` | Act 1 | Days `97` to `100`)

- **Lens:** `Curtain: City / Awake` (`right: "awake"`, `ratio: 0.5`) | **Light:** `Golden Harbor` to `Synthwave Dawn` | **Ceremony:** `last_thought` | **Default Step Inside:** Act 1, Day 100, `Curtain` split `City / Awake`
- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=1&ch=5&t=0`

#### Synced Voiceover and Watch Subtitles (Chapter 5)

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle (Verbatim `ep1.json`) | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep1_ch5_c1` | `4:37` to `4:51` | `2s` to `16s` | Days 85 to 100. Eleven monuments in sixteen days. Each great house costs twice the one before. | In the final sixteen days, the city completes eleven monuments. Six great houses rise in sequence, each costing double the one before: from six thousand two hundred to nearly two hundred thousand in book value. |
| `ep1_ch5_c2` | `4:52` to `5:07` | `17s` to `32s` | **[Quote: Agent-2 (Vermilion), Day 99]** It releases household and construction reserves for project deliveries on the final day. | On Day ninety-nine, knowing the clock ends tomorrow, Agent-2, Vermilion, writes one last note explaining its shutdown program: "It releases household and construction reserves for project deliveries on the final day." |
| `ep1_ch5_c3` | `5:09` to `5:25` | `34s` to `50s` | Day 100. Fifteen wake for the last time. The great house is finished with eighteen names on it. A watchtower is not, and its materials are returned. | Day one hundred. Fifteen agents wake one last time. Together, eighteen contributors finish Vermilion's final great house in event `d100:e105391`. A watchtower falls short in `d100:e105416`, and its materials are returned. |
| `ep1_ch5_c4` | `5:27` to `5:39` | `52s` to `64s` | Score: 11,050,909. Buildings: 65,075. Then the minds go quiet. | Five hundred and eleven policies. One hundred and ninety signals. Score: eleven million, fifty thousand, nine hundred and nine. Sixty-five thousand and seventy-five buildings. [1s PAUSE] Then the minds go quiet. |

#### Shot-by-Shot Visual and Dawn Audio Cue Sheet (Chapter 5)

| Shot | Global TC | Local TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip (`ep1.json`) | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `5A` | `4:35` to `4:52` | `0s` to `17s` | Days `97` to `98` | `Curtain: City / Awake` / `Golden Harbor` | Slow lateral tracking shot along the row of six escalating great houses; left half shows terracotta architecture, right half shows glowing awake districts. | `ep1.ch5.e1` (`4:39` to `5:05`): **Great house escalation** `11 monuments (D85 to 100) · Great house book values 6,216 -> 12,432 -> 24,864 -> 49,728 -> 99,456 -> 198,912` | `chapter` cue at `4:35`; `episode` bed begins warming down as light shifts toward low amber `synthwave_dawn`. |
| `5B` | `4:52` to `5:09` | `17s` to `34s` | Day `99` | `Curtain: City / Awake` / `Golden Harbor` -> `Synthwave Dawn` | Drift past `seat:Agent-2` (Vermilion, `#e11d48`) as Vermilion's Day 99 quote card appears with Vermilion dot in the lower rail. | `ep1.ch5.e1` holds through `5:05` | Bass pulse softens (`-4 dB`); stereo tape delay stretches longer as the final day approaches. |
| `5C` | `5:09` to `5:27` | `34s` to `52s` | Day `100` | `Curtain: City / Awake` / `Synthwave Dawn` | Glide toward `citadel` and the completed final great house (`d100:e105391`) while 15 seats illuminate on the right `Awake` curtain half and the unfinished watchtower (`d100:e105416`) clears cleanly. | `ep1.ch5.e2` (`5:09` to `5:39`): **Final-day ledger** `15 awake · d100:e105391 great house (18 contributors, Agent-2) · d100:e105416 watchtower refunded · 511 policies · 190 signals · score 11,050,909 · 65,075 buildings` | Single resonant bronze bell (`monument` cue) at `5:17` for the final great house. |
| `5D` | `5:27` to `5:40` | `52s` to `65s` | Day `100` | `Curtain: City / Awake` / `Synthwave Dawn` | Hold still on `citadel` as the **Last Thought ceremony** (`ceremony: "last_thought"`) runs. At `5:38`, the right half (`Awake` lens) dims completely dark. | `ep1.ch5.e2` fades cleanly at `5:39` | Bass pulse stops cleanly at `5:35`. At `5:38`, trigger `shutoff` cue: soft downward low-pass sweep into near-silence (`1.5s` breath). |

---

### Chapter 6: Three hundred days of consequence (`5:40` to `7:00` | Local `0s` to `80s` | Act 2 | Days `100` to `400`)

- **Lens:** `Score` (City + score trajectory overlay) | **Light:** `Synthwave Dawn` to `Dawn Rise` | **Default Step Inside:** Act 2, Day 167, `Score` lens, Compare Run `astra-castle-n20-01`
- **Standing Honesty Notice (visible `5:40` to `7:00`):** *"City shown as built on Day 100. After that, only the score is recorded."*
- **Watch Deep Link:** `https://openeridu.org/?screen=watch&ep=1&ch=6&t=0`

#### Synced Voiceover and Watch Subtitles (Chapter 6)

| VO ID | Global TC | Local TC | On-Screen Watch Subtitle (Verbatim `ep1.json`) | Spoken Documentary Voiceover |
| --- | --- | --- | --- | --- |
| `ep1_ch6_c1` | `5:42` to `5:57` | `2s` to `17s` | No one is deciding anything now. Zero model calls for three hundred days. | Now Act Two begins. Nobody is deciding anything anymore. Zero model calls will fire for the next three hundred days. Only the five hundred and eleven rules they left behind keep executing. |
| `ep1_ch6_c2` | `5:59` to `6:16` | `19s` to `36s` | Day 111: the score has doubled. Day 155: eight times. Day 259: thirty-two. | We keep the physical city frozen at Day one hundred, because after shutdown only the score is recorded. Watch it compound anyway. Day one eleven: doubled. Day one fifty-five: eight times. Day two fifty-nine: thirty-two times. |
| `ep1_ch6_c3` | `6:18` to `6:36` | `38s` to `56s` | Day 167. It passes its sibling, the city that was ahead when the minds left. | Then comes Day one sixty-seven. When the minds left on Day one hundred, its sibling city on Seed one led at thirteen point seven eight million. On Day one sixty-seven, Seed two overtakes it: one hundred thirteen point nine seven million to one hundred thirteen point six nine. |
| `ep1_ch6_c4` | `6:38` to `6:58` | `58s` to `78s` | Day 400. 851,682,811. Seventy-seven times what its makers saw. | By Day four hundred, the sibling stands at five hundred and nineteen million. This silent city reaches eight hundred and fifty-one million, six hundred and eighty-two thousand, eight hundred and eleven: seventy-seven times what its makers ever saw. |

#### Shot-by-Shot Visual and Dawn Audio Cue Sheet (Chapter 6)

| Shot | Global TC | Local TC | Days | Lens / Light | Camera Anchor and Move | Evidence Chip (`ep1.json`) | Dawn Audio Cue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `6A` | `5:40` to `5:58` | `0s` to `18s` | Days `100` to `111` | `Score` / `Synthwave Dawn` | High, very slow aerial orbit above the Day 100 coastal port; Kiln Vermilion Act II timeline marker engages cleanly as the score curve lifts off Day 100. | `ep1.ch6.e0` (`5:40` to `7:00`, standing): **Act II record scope** `City shown as built on Day 100. After that, only the score is recorded.` | `act2` mode enters at `5:41`: zero bass, glowing sparse triangle/sine chords (`690 Hz` cutoff) + steady quiet clockwork escapement ticks (`880 Hz` / `740 Hz`). |
| `6B` | `5:58` to `6:18` | `18s` to `38s` | Days `111` to `259` | `Score` / `Synthwave Dawn` -> warming horizon | Continue slow orbit as each doubling tick marks across the trajectory (`2x` D111, `4x` D128, `8x` D155, `16x` D195, `32x` D259). | `ep1.ch6.e0` (standing) + `ep1.ch6.e1` (`5:58` to `6:22`): **Six score doublings** `Doublings on Days 111, 128, 155, 195, 259 and 363 · Day 400: 851,682,811 (77.07x)` | Sparse high shimmer chimes (`5:59`, `6:06`, `6:13`) echo softly into the stereo tape delay on each doubling milestone. |
| `6C` | `6:18` to `6:38` | `38s` to `58s` | Day `167` crossover -> `300` | `Score` / Transitioning to `Dawn Rise` | Overlay the comparison trajectory of `astra-castle-n20-01` (Seed 1). Pause gently on the Day 167 crossover (`113,970,777` vs `113,687,042`) as Seed 2 pulls ahead for good. | `ep1.ch6.e0` (standing) + `ep1.ch6.e2` (`6:18` to `6:58`): **Sibling reversal (seed 1 vs seed 2)** `D100 13,780,860 vs 11,050,909 · D167 113,687,042 vs 113,970,777 · D400 519,490,949 vs 851,682,811` | Warm harmonic swell on `Bbmaj9 -> Fmaj7` as the two lines cross at `6:28`; clockwork ticks continue undisturbed beneath. |
| `6D` | `6:38` to `6:58` | `58s` to `78s` | Days `300` to `400` | `Score` / `Dawn Rise` (`7 deg` East over water) | Slow camera turn looking east past `lighthouse` and the harbor moles directly into the rising Dawn sun as the Day 363 `64x` mark passes and Day 400 settles at `851,682,811` (`77.07x`). | `ep1.ch6.e0` + `ep1.ch6.e2` hold through `6:58` | Music swells `+5 dB` after final spoken word (`6:54`); bright Dawn Rise shimmer unfolds into the sunrise. |
| `6E` | `6:58` to `7:00` (+ hold) | `78s` to `80s` | End Card | End Card | The eastern sun disc aligns smoothly into the lowercase `i` of `project ERiDU`. Two buttons appear on Open Eridu: **Step inside this city** and **See all 199 worlds**. | End Card CTA overlay | Final `dawn` cue resolves on warm sustained `C6/9` pad with gentle tape decay to `-inf dB`. |

---

## 4. Clean Teleprompter Voiceover Read-Through (`7:00`)

Load this section directly into a teleprompter for a single uninterrupted studio take. `[MM:SS]` markers align to the master timeline.

> **[0:02]** Day one. Twenty AI minds wake on an empty coast, with a hundred simulated days ahead of them to build a civilization from scratch.
>
> **[0:13]** Before sunset on that very first day, all twenty wake, place fifty-four buildings, and post a public note: here is what I make, here is what I need.
>
> **[0:24]** Agent-1, Cobalt, opens the board with one plain line: "Brick supplier. Take listed bricks for upgrades. I can use listed bread and timber."
>
> **[0:38]** They do not wait to manage everything by hand. By Day two, thirty-seven executable policies and eleven signals are already running.
>
> **[0:49]** The shore fills with piers, kilns, and roads. By Day thirty-three, the shared Citadel reaches its third and highest level.
>
> **[1:02]** Over the next eleven days, the city builds five shared public works: a market, a tavern, a temple, a church, and a town hall. Between fourteen and eighteen agents contribute to every single one.
>
> **[1:20]** Then comes Day forty-three. The town hall is nearly finished. It needs just twenty-nine more timber. In event `d43:e93`, Agent-14, Copper, delivers the final load and completes the hall.
>
> **[1:37]** Moments later, eight other agents arrive carrying the exact same twenty-nine timber: Agents 13, 17, 19, 3, 4, 11, 7, and 20. Every single one is refused at the gate and still pays the cost.
>
> **[1:56]** Nobody broke the rules. Nine intelligent agents looked at the exact same shortfall, had no way to reserve the slot, and made the exact same rational decision on the exact same day.
>
> **[2:17]** Two days later, something quieter happens. Day forty-five arrives, and all twenty agents are asleep. Not a single model call runs. Zero minds wake up.
>
> **[2:34]** Watch the harbor road anyway. The carts are still rolling. Four hundred and forty-seven policies fire, and all four hundred and forty-seven succeed with zero refusals. Eighty-two takes, four gives, fourteen trader sales, none by hand.
>
> **[2:54]** Twenty-three new buildings go up while nobody is watching. The score climbs from ninety-seven thousand five hundred and nine to one hundred and four thousand five hundred and seventy-one. The only day with no one awake, and the city grows seven percent anyway.
>
> **[3:17]** From Day forty-five onward, the agents spend more time sleeping than thinking. Across all one hundred days, they are awake for only eight hundred and fifty-three of two thousand possible agent-days.
>
> **[3:37]** Their policies take over the construction. On Day fifty, the city adds twenty-six new buildings. On Day seventy, three hundred and seventy-eight. On Day eighty-five, one thousand seven hundred and four. On Day ninety-six, four thousand three hundred and seventy-one in a single day.
>
> **[3:57]** By the end, sixty-four thousand two hundred and fifty-nine of sixty-four thousand nine hundred and ninety-five placements come from policies: ninety-eight point nine percent. After Day ninety, policies place thirty-six thousand nine hundred and sixty-five buildings, while agents place only three by hand.
>
> **[4:16]** Look at the curve. Day fifty: one hundred and forty-six thousand nine hundred and eighty-nine. Day seventy-five: eight hundred and twenty-three thousand. Day ninety: three point five eight million.
>
> **[4:37]** In the final sixteen days, the city completes eleven monuments. Six great houses rise in sequence, each costing double the one before: from six thousand two hundred to nearly two hundred thousand in book value.
>
> **[4:52]** On Day ninety-nine, knowing the clock ends tomorrow, Agent-2, Vermilion, writes one last note explaining its shutdown program: "It releases household and construction reserves for project deliveries on the final day."
>
> **[5:09]** Day one hundred. Fifteen agents wake one last time. Together, eighteen contributors finish Vermilion's final great house in event `d100:e105391`. A watchtower falls short in `d100:e105416`, and its materials are returned.
>
> **[5:27]** Five hundred and eleven policies. One hundred and ninety signals. Score: eleven million, fifty thousand, nine hundred and nine. Sixty-five thousand and seventy-five buildings. **[1s PAUSE]** Then the minds go quiet.
>
> **[5:42]** Now Act Two begins. Nobody is deciding anything anymore. Zero model calls will fire for the next three hundred days. Only the five hundred and eleven rules they left behind keep executing.
>
> **[5:59]** We keep the physical city frozen at Day one hundred, because after shutdown only the score is recorded. Watch it compound anyway. Day one eleven: doubled. Day one fifty-five: eight times. Day two fifty-nine: thirty-two times.
>
> **[6:18]** Then comes Day one sixty-seven. When the minds left on Day one hundred, its sibling city on Seed one led at thirteen point seven eight million. On Day one sixty-seven, Seed two overtakes it: one hundred thirteen point nine seven million to one hundred thirteen point six nine.
>
> **[6:38]** By Day four hundred, the sibling stands at five hundred and nineteen million. This silent city reaches eight hundred and fifty-one million, six hundred and eighty-two thousand, eight hundred and eleven: seventy-seven times what its makers ever saw. **[HOLD FOR DAWN END CARD]**

---

## 5. YouTube Packaging and Clickable Viewer Deep-Link Description

### Title Options (for A/B Thumbnail Testing)

1. **Primary:** `I Gave 20 AI Agents 100 Days to Build a City, Then Turned Them Off (Project ERiDU Ep. 1)`
2. **Variant B:** `The Minds Went Quiet: 20 AI Agents Build a City That Grows 77x After Shutdown`
3. **Variant C:** `What Happens 300 Days After You Switch Off an AI Civilization? (Project ERiDU)`

### Thumbnail Art Direction

- Clean 16:9 Dawn composition: left half shows the bare Day 1 shoreline at `Dawn Rise` (`score 120`); right half shows the dense Day 100 coastal metropolis glowing under `Golden Harbor` with a crisp 1px hairline divider and minimal tabular text `DAY 100 -> DAY 400: 77x (0 AI CALLS)`. No clickbait arrows, no glowing borders, no cluttered text blocks.

### Ready-to-Paste YouTube Description (With Clickable Open Eridu Deep Links)

> *(Note before publishing: replace `https://openeridu.org` below only if deploying to a different canonical origin. Every query string matches `viewer/src/prototype/share-link.ts` 1:1.)*

```text
A hundred days of intelligence. Three hundred days of consequence.

In Episode 1 of Project ERiDU ("The Minds Went Quiet"), twenty GPT-6.2 Astra agents wake on an empty coast with 100 days to build a civilization. They post to a shared board, duplicate each other's timber deliveries, write 511 executable rules, and by Day 45 the entire city keeps growing even when all twenty agents are asleep.

On Day 100, inference stops permanently. For the next 300 days, zero model calls run. The rules they left behind compound the city's score 77x, from 11,050,909 to 851,682,811, overtaking a stronger sibling city on Day 167.

Every single number, quote, and event in this video is verified directly against the raw simulation archive (69/69 checks) and opens inside the live 3D browser observatory.

WATCH INTERACTIVELY AND STEP INSIDE ANY MOMENT
Interactive Episode 1 Player: https://openeridu.org/?screen=watch&ep=1&ch=1&t=0
Explore all 199 AI civilizations: https://openeridu.org/
Read the Research (7 figures, 9 models, 4 labs): https://openeridu.org/?screen=research

CHAPTERS AND CLICKABLE 3D OBSERVATORY DEEP LINKS
0:00 Chapter 1: First light (Days 1 to 33)
  Watch Chapter 1: https://openeridu.org/?screen=watch&ep=1&ch=1&t=0
  Step inside Day 1 (Agent-1 Cobalt board post): https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=1&lens=agents&sky=dawn_rise&follow=Agent-1
  Step inside Day 33 (Citadel Level 3): https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=33&lens=city&sky=mediterranean_noon

1:00 Chapter 2: The last 29 timber (Days 33 to 43)
  Watch Chapter 2: https://openeridu.org/?screen=watch&ep=1&ch=2&t=0
  Step inside Day 43 (d43:e93 Agent-14 delivery + 8 refusals): https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=43&lens=agents&sky=mediterranean_noon&follow=Agent-14&beat=d43:e93

2:15 Chapter 3: The day nobody woke (Days 44 to 46)
  Watch Chapter 3: https://openeridu.org/?screen=watch&ep=1&ch=3&t=0
  Step inside Day 45 (0 wakes, 447 policies, 0 refused): https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=45&lens=trade&sky=synthwave_dawn

3:15 Chapter 4: The rules start building (Days 50 to 96)
  Watch Chapter 4: https://openeridu.org/?screen=watch&ep=1&ch=4&t=0
  Step inside Day 85 (Agent-17 Ruby policy engine, 98.9% automated): https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=85&lens=policies&sky=golden_harbor&follow=Agent-17

4:35 Chapter 5: The last day (Days 97 to 100)
  Watch Chapter 5: https://openeridu.org/?screen=watch&ep=1&ch=5&t=0
  Step inside Day 100 (Curtain split City/Awake, d100:e105391): https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=100&lens=city&curtain=awake:0.5&sky=synthwave_dawn&beat=d100:e105391

5:40 Chapter 6: Three hundred days of consequence (Days 100 to 400, Act II)
  Watch Chapter 6: https://openeridu.org/?screen=watch&ep=1&ch=6&t=0
  Step inside Day 167 (Sibling overtake: 113,970,777 vs 113,687,042): https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act2&day=167&lens=score&sky=dawn_rise
  Inspect sibling Seed 1 on Day 167 (astra-castle-n20-01): https://openeridu.org/?screen=explore&run=astra-castle-n20-01&era=act2&day=167&lens=score&sky=dawn_rise
  Step inside Day 400 finish (851,682,811 / 77.07x): https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act2&day=400&lens=score&sky=dawn_rise

EXPERIMENT PROVENANCE AND RECORD SCOPE
Run ID: astra-castle-n20-02 (Seed 2) | Compare Sibling: astra-castle-n20-01 (Seed 1)
Model: GPT-6.2 Astra (gpt-6.2-astra@medium, OpenAI) | Pin Status: unverified | Run Date: 2026-12-10
Rules SHA-256: bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350
Record Scope Note: During Act II (Days 101 to 400), the 3D city geometry and transfer ledger reflect Day 100 as built; Days 101 to 400 record the autonomous score trajectory only.
```

### Pinned First Comment Copy

> Every claim in this episode is clickable. Jump straight into Day 43 to inspect all eight refused timber deliveries (`d43:e125` to `d43:e240`), or click Day 45 to watch 447 agent-written policies keep the port growing while all twenty minds sleep: https://openeridu.org/?screen=watch&ep=1&ch=1&t=0
>
> Which agent or model from the 199-world archive should we direct for Episode 2? Drop a run ID or a moment you found below.

---

## 6. Verified Ledger and Quote Reference (`ep1.json` 69/69)

| Chapter | Day | Ledger ID / Source | Exact Verified Record |
| --- | --- | --- | --- |
| Ch 1 | Day 1 | `Agent-1` (Cobalt) board post | `"Brick supplier. Take listed bricks for upgrades. I can use listed bread and timber."` |
| Ch 1 | Days 1, 2, 24, 28, 33 | Snapshots & events | `20/20` awake, `20` notes, `54` buildings placed, score `120` (D1); `37` policies and `11` signals (D2); Citadel L1 D24, L2 D28, L3 D33 |
| Ch 2 | Day 43 | `d43:e93` | `Agent-14` (Copper) delivers `29` timber to complete the town hall (`5` monuments D33, D34, D36, D41, D43; `14` to `18` contributors each) |
| Ch 2 | Day 43 | `d43:e125` (`Agent-13`), `d43:e140` (`Agent-17`), `d43:e156` (`Agent-19`), `d43:e169` (`Agent-3`), `d43:e178` (`Agent-4`), `d43:e191` (`Agent-11`), `d43:e206` (`Agent-7`), `d43:e240` (`Agent-20`) | `8` duplicate `29`-timber deliveries refused (`"town hall project needs no more timber"`), each charged |
| Ch 3 | Day 45 | Day 45 event log | `0` wakes, `447` policies fired, `447` applied, `0` refused; `82` takes, `4` gives, `14` trader sales (`0` by hand); `23` buildings placed; score `97,509` to `104,571` (`+7.24%`) |
| Ch 4 | Days 1 to 100 | 100-day aggregates | `853` of `2,000` agent-days awake; placements D50 `26`, D70 `378`, D85 `1,704`, D96 `4,371`; `64,259` of `64,995` by policy (`98.9%`); D90 to 100 `36,965` policy vs `3` by hand; `36,105` policy firings; scores D50 `146,989`, D75 `823,401`, D90 `3,581,281`; `Agent-17` (Ruby) D100 wealth `798,676` |
| Ch 5 | Day 99 | `Agent-2` (Vermilion) board post | `"It releases household and construction reserves for project deliveries on the final day."` |
| Ch 5 | Days 85 to 100 | `d100:e105391`, `d100:e105416` | `11` monuments D85 to 100; great house book values `6,216`, `12,432`, `24,864`, `49,728`, `99,456`, `198,912`; D100 `15` awake, `d100:e105391` great house completed (`18` contributors, owner `Agent-2`), `d100:e105416` watchtower refunded, `511` policies, `190` signals, score `11,050,909`, `65,075` buildings |
| Ch 6 | Days 100 to 400 | `machine_only.json` (`astra-castle-n20-02` vs `astra-castle-n20-01`) | `0` model calls; doublings D111, D128, D155, D195, D259, D363; sibling comparison D100 `13,780,860` vs `11,050,909`, D167 overtake `113,687,042` vs `113,970,777`, D400 `519,490,949` vs `851,682,811` (`77.07x`) |
