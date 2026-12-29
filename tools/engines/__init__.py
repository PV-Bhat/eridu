"""Engine interfaces (native Rust `eridu_act2` + `FastEngine` + canonical Python)."""

from .act2_api import continue_days, rust_available, rust_binary_path

__all__ = ["continue_days", "rust_available", "rust_binary_path"]
