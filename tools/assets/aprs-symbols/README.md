# APRS symbols

Source: **https://github.com/hessu/aprs-symbols/** by Heikki Hannikainen, OH7LZB
(the 24 px PNG sheets, copied unchanged).

The set's README describes it as a symbol set "which can be used by any APRS
applications, for free", and asks for a pointer back to the source, which is
the link above. There is no single licence for the whole set: the source and
licence of each symbol are listed in [aprs-symbols-COPYRIGHT.md](../../../src/tdeck_ui/licenses/aprs-symbols-COPYRIGHT.md), copied
unchanged from that repository. In short:

- Symbols drawn new by OH7LZB: CC BY-SA 2.0.
- Symbols vectorised from the classic APRS set (WA8LMF / G4IDE / KH4G):
  licence of the originals unknown. These are the symbols used by most APRS
  software.
- Others: public domain or CC licences that allow reuse, as listed per symbol.
- Company logos (Apple `/M`, Windows `/Z`, Kenwood `\K`): trademarks of those
  companies.

## How the firmware uses them

`tools/gen_symbols.py` packs these sheets into `src/tdeck_ui/tdui_symbols.h`
for the T-Deck Plus UI. The three company logos are **not** packed: the UI
shows the symbol code as text for them instead. The sheets in this folder are
the unmodified source images and still contain them.
