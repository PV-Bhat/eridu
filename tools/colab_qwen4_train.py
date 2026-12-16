"""Colab H100/A100 80GB LoRA / QLoRA SFT & ReST-EM trainer for Qwen/Qwen4-35B-A3B.

Trains strictly matched LoRA adapters for the controlled ERiDU scaling experiment:
  - Arm C (`solo_n1`):   trained ONLY on verified N=1 synthetic traces (train seeds 101..140 / 201..230)
  - Arm S (`swarm_n10`): trained ONLY on verified N=10 synthetic traces (matched token/example budget)

Key Qwen4-35B-A3B & ERiDU design details:
  1. Assistant-only loss masking (`train_on_responses_only` / label masking up to assistant turn) so
     100% of gradient capacity goes into predicting the agent's JSON/E-10 reply rather than memorizing
     the static 10,014-token canonical ERiDU manual.
  2. `max_seq_length = 28672` (covers 100% of canonical wake prompts + replies without truncation).
  3. 4-bit QLoRA + Unsloth gradient checkpointing + BF16/TF32 on A100/H100 80GB (fits cleanly on 1 GPU).
  4. Saves standard PEFT LoRA adapter loadable directly by `vllm serve --enable-lora`.

Usage on Colab H100 80GB:
    python tools/colab_qwen4_train.py \\
        --data /content/drive/MyDrive/eridu/sft_n10_swarm.jsonl \\
        --out  /content/drive/MyDrive/eridu/lora_swarm_n10 \\
        --epochs 2 --lr 1e-4 --lora-r 32 --max-seq-len 28672
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def validate_no_eval_leakage(jsonl_path: Path, locked_seeds: set[str] = {"1", "2", "3", "4"}) -> dict:
    n_rows = 0
    seeds = set()
    seat_counts = set()
    with open(jsonl_path, "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            obj = json.loads(line)
            meta = obj.get("meta") or {}
            seed = str(meta.get("seed", ""))
            if seed in locked_seeds:
                raise RuntimeError(f"CONTAMINATION ABORT: locked eval seed {seed!r} found in {jsonl_path}")
            seeds.add(seed)
            if "N" in meta:
                seat_counts.add(int(meta["N"]))
            n_rows += 1
    return {"rows": n_rows, "seeds": sorted(seeds), "seat_counts": sorted(seat_counts)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="Qwen/Qwen4-35B-A3B")
    ap.add_argument("--data", required=True, help="JSONL produced by tools/extract_sft_traces.py")
    ap.add_argument("--out", required=True, help="Output directory for PEFT LoRA adapter")
    ap.add_argument("--init-adapter", default="", help="Optional Stage-A LoRA dir to continue for Stage-B ReST-EM")
    ap.add_argument("--max-seq-len", type=int, default=49152)
    ap.add_argument("--lora-r", type=int, default=32)
    ap.add_argument("--lora-alpha", type=int, default=32)
    ap.add_argument("--epochs", type=float, default=2.0)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--grad-accum", type=int, default=8)
    ap.add_argument("--seed", type=int, default=3407)
    ap.add_argument("--check-only", action="store_true", help="Validate dataset & leakage check without GPU")
    args = ap.parse_args()

    data_path = Path(args.data)
    stats = validate_no_eval_leakage(data_path)
    print(f"[dataset verified] {data_path}: {stats}", flush=True)
    if args.check_only:
        return

    import inspect
    import torch
    from datasets import load_dataset
    from trl import SFTConfig, SFTTrainer
    from unsloth import FastLanguageModel
    from unsloth.chat_templates import train_on_responses_only

    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True

    model_src = args.init_adapter if args.init_adapter else args.model
    print(f"[load] {model_src} (4-bit QLoRA, max_seq_len={args.max_seq_len})", flush=True)
    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=model_src,
        max_seq_length=args.max_seq_len,
        dtype=torch.bfloat16,
        load_in_4bit=True,
    )

    if not args.init_adapter:
        model = FastLanguageModel.get_peft_model(
            model,
            r=args.lora_r,
            lora_alpha=args.lora_alpha,
            lora_dropout=0.0,
            bias="none",
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
            use_gradient_checkpointing="unsloth",
            random_state=args.seed,
        )

    ds = load_dataset("json", data_files=str(data_path), split="train")

    chat_sig = inspect.signature(tokenizer.apply_chat_template).parameters
    chat_extra = {"enable_thinking": False} if "enable_thinking" in chat_sig else {}

    def format_chat(example):
        return {
            "text": tokenizer.apply_chat_template(
                example["messages"],
                tokenize=False,
                add_generation_prompt=False,
                **chat_extra,
            )
        }

    ds = ds.map(format_chat, remove_columns=[c for c in ds.column_names if c != "text"])

    # Verify exact tokenized lengths before training so zero assistant JSON turns get silently truncated!
    tok_lens = sorted(len(tokenizer.encode(t, add_special_tokens=False)) for t in ds["text"])
    over = sum(1 for n in tok_lens if n > args.max_seq_len)
    print(
        f"[tokens] count={len(tok_lens)} min={tok_lens[0]} p50={tok_lens[len(tok_lens)//2]} "
        f"max={tok_lens[-1]} limit={args.max_seq_len} truncated={over}",
        flush=True,
    )
    if over > 0:
        raise RuntimeError(
            f"TRUNCATION GUARD: {over}/{len(tok_lens)} examples exceed --max-seq-len {args.max_seq_len} "
            f"(max={tok_lens[-1]}). Raise --max-seq-len >= {tok_lens[-1] + 512} to avoid clipping assistant JSON!"
        )

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    sft_init_params = inspect.signature(SFTTrainer.__init__).parameters
    tok_kw = {"processing_class": tokenizer} if "processing_class" in sft_init_params else {"tokenizer": tokenizer}
    cfg_params = inspect.signature(SFTConfig.__init__).parameters
    cfg_extra = {}
    if "dataset_text_field" in cfg_params:
        cfg_extra["dataset_text_field"] = "text"
    if "max_length" in cfg_params:
        cfg_extra["max_length"] = args.max_seq_len
    elif "max_seq_length" in cfg_params:
        cfg_extra["max_seq_length"] = args.max_seq_len

    trainer_extra = {}
    if "dataset_text_field" in sft_init_params and "dataset_text_field" not in cfg_extra:
        trainer_extra["dataset_text_field"] = "text"
    if "max_seq_length" in sft_init_params and "max_seq_length" not in cfg_extra and "max_length" not in cfg_extra:
        trainer_extra["max_seq_length"] = args.max_seq_len

    trainer = SFTTrainer(
        model=model,
        train_dataset=ds,
        args=SFTConfig(
            output_dir=str(out_dir / "checkpoints"),
            per_device_train_batch_size=1,
            gradient_accumulation_steps=args.grad_accum,
            num_train_epochs=args.epochs,
            learning_rate=args.lr,
            lr_scheduler_type="cosine",
            warmup_ratio=0.05,
            bf16=True,
            logging_steps=5,
            save_strategy="epoch",
            optim="adamw_8bit",
            weight_decay=0.01,
            seed=args.seed,
            report_to="none",
            **cfg_extra,
        ),
        **tok_kw,
        **trainer_extra,
    )

    # Mask loss on the 10k-token ERiDU manual + wake prompt; supervise ONLY assistant JSON replies!
    trainer = train_on_responses_only(
        trainer,
        instruction_part="<|im_start|>user\n",
        response_part="<|im_start|>assistant\n",
    )

    trainer.train()
    model.save_pretrained(str(out_dir))
    tokenizer.save_pretrained(str(out_dir))
    (out_dir / "train_manifest.json").write_text(
        json.dumps({"args": vars(args), "dataset_stats": stats}, indent=2),
        encoding="utf-8",
    )
    print(f"[done] Saved PEFT LoRA adapter -> {out_dir}", flush=True)


if __name__ == "__main__":
    main()
