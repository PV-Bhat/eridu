# Build context: this folder (environment/). engine/ is a byte copy of the frozen eridu/ and tools/fast_sim/.
FROM python:3.12.7-slim-bookworm

ENV LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    TZ=UTC \
    PYTHONHASHSEED=0 \
    PYTHONUTF8=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    TIKTOKEN_CACHE_DIR=/opt/tiktoken

WORKDIR /opt/openeridu

COPY requirements.txt ./
RUN pip install --no-deps -r requirements.txt

# The wake renderer counts tokens with o200k_base. Fetch it now, so that no run needs the network for it.
RUN python -c "import tiktoken; tiktoken.get_encoding('o200k_base')"

COPY engine/ ./engine/
COPY entrypoint.py private_world_spec.py instruction.md ./

# Fail the build, not the evaluation, if the packaged engine misses its known floor.
RUN python entrypoint.py --mode passive --act2-days 0 \
    | python -c "import json, sys; assert json.load(sys.stdin)['cells'][0]['score'] == 606" \
    && chmod -R a-w /opt/openeridu /opt/tiktoken \
    && mkdir -p /workspace/run /logs/verifier

WORKDIR /workspace

# No secret is baked in: the salt and the endpoint key are read from the environment at run time.
CMD ["python", "/opt/openeridu/entrypoint.py", "--mode", "passive"]
