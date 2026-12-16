# OpenEridu Gen-0 Behavioral Genomic Atlas (`contrib` Frontier Runs)

**Generated:** `18` completed frontier runs scanned bit-exact (`fast_sim`) in `406.5s` (zero edits to `eridu/`, read-only SQLite analysis).

> **Scientific Hygiene Note:** All runs in this Gen-0 diagnostic atlas come from Seeds `1..4`. Any Directed Evolution playbook or training traces derived from these insights MUST be evaluated on strictly held-out fresh evaluation seeds (e.g., Seeds `{5, 6, 7, 8, 9}`) with zero seed overlap.

---

## 1. Per-Run Genomic Scan Summary

| Run | `N` | Seed | Score | Score/Ag | Wakes | 50% Takeoff Day | Exons | Silent (Junk) | Deleterious | Worst Single Wake (`dV_proj`) | Best Single Wake (`dV_proj`) | Bit-Exact |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `astra-contrib-solo-01-a` | `1` | `1` | `2,150,263` | **`2,150,263`** | `37` | `D56` | `8` | `13` | `4` | `-2,484,056` | `+2,296,465` | `True` |
| `neon-contrib-solo-01-b` | `1` | `1` | `230,520` | **`230,520`** | `14` | `D62` | `5` | `4` | `3` | `-12,964` | `+119,079` | `True` |
| `neon-contrib-solo-01-a` | `1` | `1` | `126,949` | **`126,949`** | `12` | `D64` | `5` | `2` | `2` | `-14,094` | `+59,489` | `True` |
| `neon-contrib-solo-02-a` | `1` | `2` | `69,110` | **`69,110`** | `13` | `D66` | `6` | `3` | `1` | `-14,550` | `+34,645` | `True` |
| `fable-contrib-solo-01-a` | `1` | `1` | `61,889` | **`61,889`** | `74` | `D55` | `15` | `1` | `2` | `-20,420` | `+25,590` | `True` |
| `opus-contrib-solo-01-a` | `1` | `1` | `27,936` | **`27,936`** | `24` | `D47` | `11` | `9` | `2` | `-1,644` | `+6,630` | `True` |
| `hydrogen-contrib-solo-01-a` | `1` | `1` | `20,512` | **`20,512`** | `26` | `D31` | `4` | `7` | `2` | `-1,764` | `+7,166` | `True` |
| `hydrogen-contrib-solo-02-a` | `1` | `2` | `14,634` | **`14,634`** | `16` | `D33` | `5` | `7` | `2` | `-6,231` | `+7,338` | `True` |
| `opus-contrib-solo-02-a` | `1` | `2` | `6,677` | **`6,677`** | `42` | `D24` | `2` | `12` | `4` | `-800` | `+1,372` | `True` |
| `neon-contrib-n10-01` | `10` | `1` | `485,636` | **`48,564`** | `280` | `D60` | `9` | `12` | `0` | `-1,412` | `+44,520` | `True` |
| `hydrogen-contrib-n10-01` | `10` | `1` | `316,611` | **`31,661`** | `399` | `D48` | `4` | `22` | `0` | `-1,892` | `+21,143` | `True` |
| `fable-contrib-n10-01` | `10` | `1` | `155,744` | **`15,574`** | `636` | `D29` | `0` | `27` | `0` | `-489` | `+9,028` | `True` |
| `opus-contrib-n10-01` | `10` | `1` | `32,210` | **`3,221`** | `299` | `D11` | `0` | `30` | `0` | `-98` | `+2,394` | `True` |
| `opus-contrib-n10-02` | `10` | `2` | `25,884` | **`2,588`** | `263` | `D12` | `0` | `30` | `0` | `-464` | `+2,088` | `True` |
| `opus-contrib-n10-04` | `10` | `4` | `24,044` | **`2,404`** | `284` | `D8` | `0` | `30` | `0` | `-2,469` | `+2,433` | `True` |
| `opus-contrib-n10-03` | `10` | `3` | `23,673` | **`2,367`** | `242` | `D8` | `0` | `30` | `0` | `-98` | `+2,172` | `True` |
| `opus-contrib-n20-02` | `20` | `2` | `58,363` | **`2,918`** | `411` | `D11` | `0` | `30` | `0` | `-464` | `+3,442` | `True` |
| `opus-contrib-n20-01` | `20` | `1` | `47,940` | **`2,397`** | `500` | `D11` | `0` | `30` | `0` | `-374` | `+686` | `True` |

---

## 2. Cohort Comparison (`N = 1` Solo vs. `N = 10` Swarm vs. `N = 20` Swarm)

| Metric | `N = 1` Solo Cohort | `N = 10` Swarm Cohort | `N = 20` Swarm Cohort |
| :--- | :---: | :---: | :---: |
| Runs scanned | `9` | `7` | `2` |
| Mean Score / Agent | `300,943.3` | `15,197.2` | `2,657.6` |
| Mean Total Wakes / Run | `28.7` | `343.3` | `455.5` |
| Median 50% Takeoff Day | `Day 55` | `Day 12` | `Day 11` |
| High-Return Exon % (of knocked-out wakes) | `31.9%` | `6.2%` | `0.0%` |
| Silent / Junk DNA % | `30.4%` | `86.2%` | `100.0%` |
| Deleterious Mutation % | `11.5%` | `0.0%` | `0.0%` |
| Total Wealth Destroyed by Deleterious Wakes | `-2,778,913` | `-15,432` | `-4,950` |
| Shared Library Publish Wakes | `0` | `0` | `0` |
| Shared Library Import Wakes | `0` | `0` | `0` |
| `first_seat` Peer-Selector Wakes | `0` | `2` | `0` |

---

## 3. Symmetric Gen-0 Playbooks Generated
- **Solo (`N = 1`) Playbook:** [playbook_gen0_solo.md](../../data/playbook_gen0_solo.md)
- **Swarm (`N = 10`) Playbook:** [playbook_gen0_swarm.md](../../data/playbook_gen0_swarm.md)
