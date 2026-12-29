"""Resume a run with a longer Codex timeout without changing any source file (the journal fingerprint hashes the
source of eridu/llm.py). The timeout only decides when a wake counts as failed; prompts, events and state are not
affected, and the audit replays from the recorded attempts.
    python run_with_codex_timeout.py <seconds> <run_game.py arguments...>"""
import runpy, sys
REPO = str(__import__("pathlib").Path(__file__).resolve().parents[1])
sys.path.insert(0, REPO)
from eridu import llm  # noqa: E402
from tools.fast_live_patch import install_fast_live_patch  # noqa: E402

install_fast_live_patch(use_wal=True)
seconds = int(sys.argv[1])
_init = llm.CodexCLI.__init__


def _init_with_timeout(self, model="gpt-6-sol", timeout=seconds, effort=None):
    _init(self, model, timeout=seconds, effort=effort)


llm.CodexCLI.__init__ = _init_with_timeout
print(f"Codex timeout set to {seconds} s for this process", flush=True)
sys.argv = [REPO + "/tools/run_game.py", *sys.argv[2:]]
runpy.run_path(sys.argv[0], run_name="__main__")
