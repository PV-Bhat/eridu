# Scorecard

264 runs audited, 261 in the primary tests, 2000 draws.

| Hypothesis | Verdict | Why | Numbers |
|---|---|---|---|
| H-AO-1 | **REVISED** | dark share rises with N, but action capacity explains it | dark-share slope per doubling of N 0.041, over capacity -0.013, median coverage 0.493, rising in time in 154/168 runs |
| H-AO-2 | **REVISED** | divergence rises with N, with no link to retention | divergence 0.200 (placebo 0.752), slope per doubling 0.056, partial rho with retention -0.035 |
| H-AO-3 | **REVISED** | grades: horizon-fragile 1/2, liquidation-mirage 2/2 (2 = also beats baselines and works within families) | AUC horizon-fragile 0.833 (n=31), liquidation-mirage 0.891 (n=52) |
| H-AO-4 | **DISCARDED** | wealth is no more concentrated than swarm size alone explains | size-matched top-1 gap -0.016, median top-2 share at N>=10 0.252, effective-governor exponent 0.970 |

Holm-adjusted p: H-AO-1 dark share vs N 0.003, H-AO-2 divergence vs N 0.003, H-AO-2 divergence vs retention 0.689, H-AO-3 horizon-fragile 0.003, H-AO-3 liquidation-mirage 0.003, H-AO-4 size-matched gap 0.034.

H-AO-2 stays provisional until `commitment_check_sample.csv` is labelled and at least 80% are correct.
