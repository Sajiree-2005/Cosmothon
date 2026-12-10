"""NAFNet-style restoration network with a mask channel (trail inpainting) and an uncertainty head."""
from __future__ import annotations
import torch, torch.nn as nn, torch.nn.functional as F


class LayerNorm2d(nn.Module):
    def __init__(self, c, eps=1e-6):
        super().__init__()
        self.w = nn.Parameter(torch.ones(c)); self.b = nn.Parameter(torch.zeros(c)); self.eps = eps

    def forward(self, x):
        mu = x.mean(1, keepdim=True)
        var = (x - mu).pow(2).mean(1, keepdim=True)
        x = (x - mu) / torch.sqrt(var + self.eps)
        return self.w.view(1, -1, 1, 1) * x + self.b.view(1, -1, 1, 1)


class SimpleGate(nn.Module):
    def forward(self, x):
        a, b = x.chunk(2, 1)
        return a * b


class NAFBlock(nn.Module):
    def __init__(self, c, dw=2, ffn=2):
        super().__init__()
        d = c * dw
        self.n1 = LayerNorm2d(c)
        self.c1 = nn.Conv2d(c, d, 1); self.c2 = nn.Conv2d(d, d, 3, padding=1, groups=d)
        self.sg = SimpleGate()
        self.sca = nn.Sequential(nn.AdaptiveAvgPool2d(1), nn.Conv2d(d // 2, d // 2, 1))
        self.c3 = nn.Conv2d(d // 2, c, 1)
        self.n2 = LayerNorm2d(c)
        f = c * ffn
        self.c4 = nn.Conv2d(c, f, 1); self.c5 = nn.Conv2d(f // 2, c, 1)
        self.beta = nn.Parameter(torch.zeros(1, c, 1, 1)); self.gamma = nn.Parameter(torch.zeros(1, c, 1, 1))

    def forward(self, x):
        y = self.sg(self.c2(self.c1(self.n1(x))))
        y = self.c3(y * self.sca(y))
        x = x + y * self.beta
        y = self.c5(self.sg(self.c4(self.n2(x))))
        return x + y * self.gamma


class AstroNet(nn.Module):
    """in: (B,4+1,H,W) = 4 stabilised CFA planes + trail mask. out: mean residual (4) and log-variance (4)."""

    def __init__(self, width=32, enc=(2, 2, 4, 8), mid=12, dec=(2, 2, 2, 2), in_ch=5, out_planes=4):
        super().__init__()
        self.out_planes = out_planes
        self.intro = nn.Conv2d(in_ch, width, 3, padding=1)
        self.ending = nn.Conv2d(width, out_planes * 2, 3, padding=1)
        self.encoders, self.downs, self.decoders, self.ups = (nn.ModuleList() for _ in range(4))
        c = width
        for n in enc:
            self.encoders.append(nn.Sequential(*[NAFBlock(c) for _ in range(n)]))
            self.downs.append(nn.Conv2d(c, 2 * c, 2, 2)); c *= 2
        self.middle = nn.Sequential(*[NAFBlock(c) for _ in range(mid)])
        for n in dec:
            self.ups.append(nn.Sequential(nn.Conv2d(c, c * 2, 1, bias=False), nn.PixelShuffle(2))); c //= 2
            self.decoders.append(nn.Sequential(*[NAFBlock(c) for _ in range(n)]))
        nn.init.zeros_(self.ending.weight); nn.init.zeros_(self.ending.bias)   # start as identity
        self.pad = 2 ** len(enc)

    def forward(self, x):
        B, C, H, W = x.shape
        ph, pw = (-H) % self.pad, (-W) % self.pad
        xp = F.pad(x, (0, pw, 0, ph), mode="reflect") if (ph or pw) else x
        h = self.intro(xp); skips = []
        for e, d in zip(self.encoders, self.downs):
            h = e(h); skips.append(h); h = d(h)
        h = self.middle(h)
        for dcd, u, s in zip(self.decoders, self.ups, reversed(skips)):
            h = dcd(u(h) + s)
        o = self.ending(h)[:, :, :H, :W]
        return o[:, :self.out_planes], o[:, self.out_planes:]


def build_model(cfg):
    return AstroNet(cfg.width, tuple(cfg.enc_blocks), cfg.mid_blocks, tuple(cfg.dec_blocks))


def forward_z(model, z, zmed, mask):
    """z (B,4,H,W) stabilised, zmed (B,4,1,1) sky level, mask (B,1,H,W). Returns (z_hat, logvar) in stabilised units."""
    d = z - zmed
    res, lv = model(torch.cat([d, mask], 1))
    return z + res.float(), lv.float().clamp(-8, 6)
