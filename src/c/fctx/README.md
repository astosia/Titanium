# fctx (vendored, changed for Tangent)

From [pebble-fctx](https://github.com/jrmobley/pebble-fctx) 1.6.5 by JR Mobley (MIT licence, see LICENSE),
copied here so its anti-aliased drawing could be changed:

- The anti-aliasing buffer no longer has to cover the whole screen (24-32KB on basalt and chalk,
  more than those watches usually have free). `fctx_init_context` takes as many rows as there's
  memory for (halving from the full height down to 8), and `band_y` / `band_h` / `measuring` in
  `FContext` let a fill be measured and then drawn band by band (`prv_fill_text` in nomos.c). With
  the full height it draws exactly as before.
- The buffer is always a plain 8-bit bitmap (it was the frame buffer's format, circular on
  chalk), so `fctx_end_fill_aa` gathers and clears flags left and right of a round screen's rows.
- Nothing is built for aplite, which doesn't use fctx.

The same changes as in Loupe (another watchface of the same author, built from Tangent).

Shared copy (pebble-watchfaces skill, 20 Dec 2026), changed from Tangent's:

- Built for aplite too, unless the face adds `-DFCTX_NO_APLITE` to aplite's CFLAGS.
- Colours compared by byte instead of `gcolor_equal()`, which the aplite library generated from
  PebbleOS source lacks.
- `fctx_text.c/h`: Tangent's `prv_fctx_begin` and `prv_fill_text` as `fctx_text_begin` and
  `fctx_text_fill`.
- Depends on `pebble-utf8` (npm), not `pebble-fctx`.
- From Titanium 3.0.1 (Dec 2026): the buffer covers 64 rows (`FCTX_TEXT_ROWS`), not the whole screen, and
  `fctx_text_fill` puts it where each text is: 9KB, not 24KB, on basalt, and 17KB, not 67KB, on gabbro. It reads
  where the text really was after drawing it, so `measuring` is gone.
- The anti-aliased fill passes over pixels without an edge four at a time and draws whole runs, and looks its rows up
  once for each edge. From [@pblkit/pebble-fctx](https://github.com/eduardochiaro/pblkit) 2.1.0 by Eduardo Chiaro
  (MIT), without its 4x4 sampling, which made small text paler. All of it comes out pixel for pixel the same.
