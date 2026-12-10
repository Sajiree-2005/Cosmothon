"""Import-time stand-in for PyTorch so the real library code (everything except the network) can be tested on machines
without torch. Only installed when torch is absent. The stub makes `import torch` succeed and any other attribute
access raise ImportError, which the library's `try: import torch ... except ImportError` fallbacks already handle."""

from __future__ import annotations

import sys
import types


def install() -> None:
    torch = types.ModuleType("torch")
    nn = types.ModuleType("torch.nn")
    functional = types.ModuleType("torch.nn.functional")

    class Module:  # noqa: D401
        pass

    nn.Module = Module
    nn.functional = functional
    torch.nn = nn
    torch.no_grad = lambda: lambda fn: fn

    def _missing(name: str):
        if name.startswith("__"):  # protocol lookups (__file__, __path__...) must behave normally
            raise AttributeError(name)
        raise ImportError(f"torch stub has no attribute {name!r}")

    torch.__getattr__ = _missing  # type: ignore[attr-defined]
    nn.__getattr__ = _missing  # type: ignore[attr-defined]
    functional.__getattr__ = _missing  # type: ignore[attr-defined]
    sys.modules.update({"torch": torch, "torch.nn": nn, "torch.nn.functional": functional})
