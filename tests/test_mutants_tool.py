"""tools/mutants.py: the scratch copy holds only what the suites need, and --jobs gives the serial verdicts."""

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import mutants as M  # noqa: E402


def test_scratch_copy_holds_the_suite_inputs_only(tmp_path):
    copy = M.scratch_copy(tmp_path / "repo")
    for rel in ("eridu/engine.py", "eridu/contract.py", "tests/conftest.py", "tests/test_machine_settle.py",
                "tools/run_game.py", "tools/schema_types.py", "schemas/events.schema.json", "pyproject.toml",
                "viewer/src/events.gen.ts"):
        assert (copy / rel).is_file(), rel
    for rel in ("viewer/node_modules", "viewer/public", "docs", "archive", "reference", "tests/fixtures", ".git"):
        assert not (copy / rel).exists(), rel
    assert not list(copy.rglob("__pycache__"))
    for name, rel, old, _new in M.MUTANTS:          # every mutated file is in the copy
        assert (copy / rel).is_file(), (name, rel)


def _tiny_repo(root):
    (root / "pkg").mkdir(parents=True)
    (root / "tests").mkdir()
    (root / "pkg" / "__init__.py").write_text("", encoding="utf-8")
    (root / "pkg" / "calc.py").write_text("def add(a, b):\n    return a + b\n\n\ndef unused():\n    return 1\n",
                                          encoding="utf-8")
    (root / "tests" / "__init__.py").write_text("", encoding="utf-8")
    (root / "tests" / "test_tiny.py").write_text("from pkg.calc import add\n\n\ndef test_add():\n"
                                                 "    assert add(2, 3) == 5\n", encoding="utf-8")
    (root / "tests" / "test_machine_settle.py").write_text("def test_ok():\n    pass\n", encoding="utf-8")
    return root


TINY_MUTANTS = [
    ("tiny: subtract", "pkg/calc.py", "return a + b", "return a - b"),
    ("tiny: dead code", "pkg/calc.py", "return 1", "return 2"),
    ("tiny: missing text", "pkg/calc.py", "no such text", "x"),
    ("tiny: multiply", "pkg/calc.py", "return a + b", "return a * b"),
]


@pytest.fixture
def tiny(tmp_path, monkeypatch):
    repo = _tiny_repo(tmp_path / "src")
    monkeypatch.setattr(M, "ROOT", repo)
    monkeypatch.setattr(M, "COPY_DIRS", ["pkg", "tests"])
    monkeypatch.setattr(M, "COPY_FILES", [])
    monkeypatch.setattr(M, "TESTS", ["tests/test_tiny.py"])
    monkeypatch.setattr(M, "MUTANTS", TINY_MUTANTS)
    monkeypatch.setattr(M, "scratch_copy", lambda dest, root=repo, f=M.scratch_copy: f(dest, root))
    return repo


def test_try_mutant_restores_the_file(tiny, tmp_path):
    copy = M.scratch_copy(tmp_path / "c")
    before = (copy / "pkg" / "calc.py").read_text(encoding="utf-8")
    line, survived = M.try_mutant(copy, ["tests/test_tiny.py"], *TINY_MUTANTS[0])
    assert line.startswith("killed") and not survived
    assert (copy / "pkg" / "calc.py").read_text(encoding="utf-8") == before


@pytest.mark.parametrize("jobs", [1, 3])
def test_jobs_give_the_serial_verdicts(tiny, jobs, capsys):
    survived = M.run(None, jobs)
    assert survived == ["tiny: dead code", "tiny: missing text"]       # MUTANTS order, whatever finished first
    out = capsys.readouterr().out
    assert out.count("killed") == 2 and "SURVIVED tiny: dead code" in out


def test_cli_parses_name_and_jobs(monkeypatch):
    seen = {}
    monkeypatch.setattr(M, "run", lambda only, jobs: seen.update(only=only, jobs=jobs) or [])
    assert M.main(["settle:", "--jobs", "4"]) == 0
    assert seen == {"only": "settle:", "jobs": 4}
    assert M.main([]) == 0 and seen == {"only": None, "jobs": 1}
