# FramePulse 8K

Passive Windows x64 tool and zero-upload browser tester for measuring real mouse polling delivery, USB coalescing bursts, overlapping Allan deviation, and frame-time / DPC lag correlation.

- **Live browser test (no upload):** https://framepulse-8k.pages.dev/ (mirror: https://osukeaso.github.io/framepulse-8k/)
- **Buy Pro key (Card / Apple Pay, $6.99):** https://framepulse-8k.pages.dev/checkout?product=framepulse-8k&tier=pro
- **Instant offline Pro key (Base USDC):** https://polar-license-worker.x402-arbitrage-node.workers.dev/buy?product=framepulse-8k
- **Windows x64 binary (`v1.0.0`):** https://github.com/osukeaso/framepulse-8k/releases/tag/v1.0.0 (`FramePulse8K.exe`)

![Sample 1200x675 oscilloscope card](sample_card.png)

## Why

An 8,000 Hz mouse often reports 8,000 Hz nominally while USB hubs, xHCI controllers, or OS scheduling batch multiple packets together. FramePulse 8K separates nominal rate from independent deliveries and checks whether bursts line up with frame-time spikes or per-core interrupts.

## Quick start (Windows x64)

```powershell
.\FramePulse8K.exe demo --card sample_card.png
.\FramePulse8K.exe topology
.\FramePulse8K.exe analyze --live 5 --save-hid mouse.csv
.\FramePulse8K.exe analyze --input mouse.csv --spectrum spectrum.csv
.\FramePulse8K.exe sensitivity --sens 1 --cpi 800 --from-fov 90 --from-aspect 4:3 --to-fov 90 --to-aspect 16:9 --xi 0
```

## Methods

- **Capture**: Passive `RIDEV_INPUTSINK` message-only sink stamped with QPC at dequeue. No hooks, no overlays, no drivers, no process inspection.
- **Batching detection**: 2-Gaussian EM vs single-Gaussian log-likelihood ratio (`2 Δℓ > 3 ln(n) + 10`) to compute effective independent Hz and coalesced loss.
- **Timing stability**: Overlapping Allan deviation across 125 µs – 16 ms octaves.
- **Spectrum**: Unbinned clock-line fit + two-axis floating-mean Lomb-Scargle scan (80–10,000 Hz), phase noise floor (dBc/Hz), and interpolation ripple.
- **Sensitivity**: Exact local-derivative FOV scaling (`1/w + ξ²w`) at normalized horizontal offset `ξ`.
- **USB topology**: SetupAPI / CfgMgr32 parent-chain inspection through hubs and xHCI controllers.

## Pro commands ($6.99 offline key)

```powershell
.\FramePulse8K.exe export-card --live 5 --card live.png --license-file pro.license
.\FramePulse8K.exe correlate --input mouse.csv --frames present.csv --dpc interrupts.csv --qpc-hz 10000000 --out lags.csv --license-file pro.license
```

Exports 1200×675 RGB PNG benchmark cards and computes lagged Pearson correlations (`-2,000` to `+16,000 µs`, configurable down to `1 µs` step) against PresentMon CSV / live DXGI ETW and per-core DPC/ISR traces with Student-t p-values and Bonferroni correction.
