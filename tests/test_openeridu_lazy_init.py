"""openeridu/__init__.py loads its public names on first use: importing one submodule (the isolated ArchCode worker
does `-m openeridu.archcode_worker`) must not pull in numpy and Pillow, and every public name is the same object."""

import importlib
import json
import subprocess
import sys
from pathlib import Path

import openeridu

ROOT = Path(__file__).resolve().parents[1]


def _fresh(code):
    return subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=ROOT, check=True).stdout


def test_archcode_worker_imports_without_numpy_or_pillow():
    out = _fresh("import sys, openeridu.archcode_worker; print(sorted({'numpy', 'PIL'} & set(sys.modules)))")
    assert out.strip() == "[]"


def test_isolated_worker_still_compiles():
    proc = subprocess.run([sys.executable, "-m", "openeridu.archcode_worker"],
                          input=json.dumps({"code": "box(0,0,0,1,1,1)"}),
                          capture_output=True, text=True, cwd=ROOT, check=True)
    assert json.loads(proc.stdout)["valid"] is True


def test_every_public_name_resolves_to_its_module_object():
    for name in openeridu.__all__:
        module = importlib.import_module(f"openeridu.{openeridu._MODULE_OF[name]}")
        assert getattr(openeridu, name) is getattr(module, name)
    assert set(openeridu.__all__) <= set(dir(openeridu))


def test_from_import_and_unknown_names():
    from openeridu import AutonomousDesignAgent, compile_archcode, preview_building  # noqa: F401
    try:
        openeridu.not_a_name
    except AttributeError as exc:
        assert "not_a_name" in str(exc)
    else:
        raise AssertionError("unknown attribute did not raise")
