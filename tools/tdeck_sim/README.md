# T-Deck Plus UI simulator

Runs the real T-Deck Plus UI code (`src/tdeck_ui/`) in a browser, so layout and input can be tested before flashing.
It is the same C++ the firmware compiles, built to WebAssembly with LLVM clang (no Emscripten).

## Build
```powershell
powershell -ExecutionPolicy Bypass -File tools/tdeck_sim/build.ps1
```
Needs LLVM clang (includes `wasm-ld`). Output: `web/tdeck_ui.wasm` and `web/tdeck_ui_wasm.js` (the same, base64).
They are build output and not kept in git: build once before running.

## Run
Open `web/index.html` directly, or serve it:
```powershell
python -m http.server 8320 --bind 127.0.0.1 --directory tools/tdeck_sim/web
```

## Controls
- **Screen**: mouse = touch (tap, drag lists, tap the status bar for notifications).
- **Trackball**: arrow keys, mouse wheel over the device, or the on-screen ball. **Tab** = click.
- **Keyboard**: type on the PC, or click the on-screen T-Deck keys (`alt` then key = symbol, `alt+B` = keyboard light).
- **Side panel**: inject messages, heard stations, GPS fix/motion, battery, Bluetooth; "auto traffic" for a busy channel.
  The log shows what the device would transmit. Simulated callsigns all contain `SIM`.

## Fonts
`gen_fonts.py` regenerates `src/tdeck_ui/tdui_fonts.h` from `fonts/Montserrat-Medium.ttf` (SIL Open Font License 1.1, see `src/tdeck_ui/licenses/OFL-Montserrat.txt`).
