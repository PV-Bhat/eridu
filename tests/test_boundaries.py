"""Eridu code never imports the frozen reference copy or the old project."""
import ast
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_no_eridu_code_imports_the_reference_or_agent_market():
    offenders = []
    for path in [*ROOT.glob("eridu/**/*.py"), *ROOT.glob("tests/**/*.py"), *ROOT.glob("tools/**/*.py")]:
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            names = ([a.name for a in node.names] if isinstance(node, ast.Import)
                     else [node.module or ""] if isinstance(node, ast.ImportFrom) else [])
            offenders += [f"{path.relative_to(ROOT)}: {n}" for n in names
                          if n.split(".")[0] in ("reference", "market", "run_llm")]
    assert not offenders, offenders
