# Shadow Log

## 0.3.0 — 2026-12-30

The browser build now contains only the generator. Decoding, verification and PNG output stay in the Node build; browsers load `@holi/wasm-qr-reader` when they need to read a code.

## 0.2.0 — 2026-09-05

Added Node WASM packaging and PNG rasterization from the same styled SVG as the browser. PNG dimensions are bounded to 128–4096 pixels.
