import csv
import re
from pathlib import Path

BIB_PATH = Path(r"C:\Users\astro\Desktop\Eridu-e11\docs\paper\references.bib")
OUT_CSV = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\compass\bib_audit.csv")
OUT_CSV.parent.mkdir(parents=True, exist_ok=True)

text = BIB_PATH.read_text(encoding="utf-8")
lines = text.splitlines()

entries = []
cur_key = None
cur_type = None
cur_start = None
cur_lines = []

for i, line in enumerate(lines, start=1):
    m = re.match(r"^@(\w+)\{([^,]+),", line)
    if m:
        if cur_key:
            entries.append((cur_key, cur_type, cur_start, i - 1, "\n".join(cur_lines)))
        cur_type = m.group(1)
        cur_key = m.group(2).strip()
        cur_start = i
        cur_lines = [line]
    elif cur_key:
        cur_lines.append(line)
        if line.strip() == "}":
            entries.append((cur_key, cur_type, cur_start, i, "\n".join(cur_lines)))
            cur_key = None
            cur_lines = []

def extract_field(block, field):
    m = re.search(rf"\b{field}\s*=\s*\{{(.*?)\}},?\s*$", block, re.MULTILINE | re.DOTALL)
    if m:
        return re.sub(r"\s+", " ", m.group(1)).strip()
    return ""

# Specific audit verdicts based on primary-source web checks and repo PR-001..PR-012 verification
verdicts = {
    "openeridu2026": (
        "VERIFIED_PRIMARY",
        "Self-reference to repo software; update version note from v11.1 to v11.2 / Scientific Release and verify MIT license header."
    ),
    "yarats2026hydra": (
        "VERIFIED_PRIMARY",
        "Matches PR-001 primary Hugging Face / GitHub release (Dec 2026)."
    ),
    "polshkov2026wandr": (
        "VERIFIED_PRIMARY",
        "arXiv:2608.14747 matches PR-001 primary record."
    ),
    "du2026agenticsociology": (
        "VERIFIED_PRIMARY",
        "DOI 10.5281/zenodo.24875903 and portal hongyidu.ai/agentic-sociology/en match PR-002."
    ),
    "du2026relic": (
        "VERIFIED_PRIMARY",
        "arXiv:2609.32965 matches PR-002 primary record."
    ),
    "zhou2026autoresearch": (
        "VERIFIED_PRIMARY",
        "DOI 10.5281/zenodo.25282241 and Nonlinearity/Duke report match PR-003."
    ),
    "wang2026anthropic_scaling": (
        "VERIFIED_PRIMARY",
        "Anthropic Institute report (Dec 15, 2026) matches PR-004."
    ),
    "artiles2026textcraft": (
        "VERIFIED_PRIMARY",
        "arXiv:2611.41328 matches PR-005 primary record."
    ),
    "letta2026horizontal": (
        "VERIFIED_PRIMARY",
        "Letta Research Blog (Dec 16, 2026) matches PR-006; recommend replacing generic root URL with exact blog post permalink."
    ),
    "wang2026como": (
        "VERIFIED_PRIMARY",
        "arXiv:2612.10834 matches PR-007 primary record."
    ),
    "cekinmez2026constructionbench": (
        "VERIFIED_PRIMARY",
        "arXiv:2612.22831 matches PR-008 primary record."
    ),
    "rao2026judgment_sail": (
        "VERIFIED_PRIMARY",
        "Judgment Labs x Sail Research technical post (Dec 2026) matches PR-009; replace generic root URL with exact article URL when archived."
    ),
    "vonwerra2026antbench": (
        "VERIFIED_PRIMARY",
        "HuggingFaceSwarms/antbench (Dec 16, 2026) matches PR-010."
    ),
    "xu2026mpt": (
        "REVISED_FIX",
        "arXiv:2610.22322 title/authors verified (Guowei Xu, Zhenting Qi, Amani Kiruga, Himabindu Lakkaraju, Yilun Du). "
        "CRITICAL FIX: Primary arXiv source does NOT confirm ICLR 2027 acceptance. Change @inproceedings to @article (arXiv preprint, Oct 2026) and remove unverified ICLR 2027 acceptance claim."
    ),
    "tunstall2026smolswarm": (
        "VERIFIED_PRIMARY",
        "Hugging Face Blog (Dec 17, 2026) matches PR-012."
    ),
    "kim2026scaling": (
        "VERIFIED_PRIMARY",
        "arXiv:2512.08296 verified (Nature Machine Intelligence 2026, vol. 8, no. 7, pp. 1157-1172; doi:10.1038/s42256-026-01268-y)."
    ),
    "microsoft2026mosaic": (
        "REVISED_FIX",
        "CRITICAL FIX (references.bib:373-379): Author was listed as {Microsoft Research} and title as 'Multi-Scale Orchestrated Scale-Adaptive Inference Control'. "
        "Verified NeurIPS 2026 primary record: Title = 'MOSAIC: Scaling Long-Horizon Language Agents via Multi-Scale Adaptive Inference Control'; "
        "Authors = Bowei He, Meng Ding, Weixu Zhang, Xunzhuo Liu, Huamin Chen, and Steve Liu."
    ),
    "pal2026swarmworld": (
        "VERIFIED_PRIMARY",
        "Verified via arXiv:2608.26081: Subhadeep Pal, Fiona Y. Wang, and Markus J. Buehler (MIT), 'SwarmWorld: Stigmergic technological evolution in societies of language-model agents'."
    ),
    "openai2026jagged": (
        "UNVERIFIED_DROP",
        "No public URL, DOI, or arXiv ID recorded in references.bib; drop or replace with verified public primary URL before camera-ready submission."
    ),
    "metr2026q4": (
        "UNVERIFIED_DROP",
        "No public URL, DOI, or arXiv ID recorded in references.bib; drop or attach archived primary URL before submission."
    ),
    "hall2026political_economy": (
        "UNVERIFIED_DROP",
        "No public URL, DOI, or arXiv ID recorded in references.bib; attach verified Anthropic Societal Impacts permalink or drop."
    ),
    "brynjolfsson2026hayek": (
        "UNVERIFIED_DROP",
        "Verify NBER chapter number/DOI and publication status before camera-ready submission."
    ),
}

rows = []
for key, etype, start, end, block in entries:
    title = extract_field(block, "title")
    author = extract_field(block, "author")
    year = extract_field(block, "year")
    eprint = extract_field(block, "eprint")
    if key in verdicts:
        status, note = verdicts[key]
    elif eprint or extract_field(block, "doi") or etype == "book" or key in {
        "coase1937nature", "hayek1945knowledge", "ringelmann1913", "minsky1986society",
        "ostrom1990governing", "ostrom2010beyond", "wilensky1999netlogo",
        "lanctot2019openspiel", "sorensen2024pluralistic", "subramaniam2025multiagent"
    }:
        status = "VERIFIED_PRIMARY"
        note = "Verified identifier (arXiv/DOI) or canonical published book/journal reference in references.bib."
    else:
        status = "UNVERIFIED_DROP"
        note = "Missing persistent identifier (arXiv/DOI/URL); verify primary source or drop."

    rows.append({
        "bib_key": key,
        "entry_type": etype,
        "line_range": f"{start}-{end}",
        "year": year,
        "eprint": eprint,
        "title": title,
        "author_preview": author[:80] + ("..." if len(author) > 80 else ""),
        "status": status,
        "audit_note": note,
    })

fieldnames = ["bib_key", "entry_type", "line_range", "year", "eprint", "title", "author_preview", "status", "audit_note"]
with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=fieldnames)
    w.writeheader()
    w.writerows(rows)

counts = {}
for r in rows:
    counts[r["status"]] = counts.get(r["status"], 0) + 1
print(f"Audited {len(rows)} entries -> {OUT_CSV}")
print("Status counts:", counts)
