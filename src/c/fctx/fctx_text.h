#pragma once
#include <pebble.h>
#include "fctx.h"
#include "ffont.h"

// Memory-safe fctx text, from Tangent's prv_fctx_begin and prv_fill_text (see references/fctx-fonts.md).
//
//   FContext fctx;
//   if (!fctx_text_begin(&fctx, ctx)) return;     // no memory even for B&W: skip this frame's text
//   fctx_set_fill_color(&fctx, colour);
//   fctx_set_text_em_height(&fctx, font, 28);
//   fctx_text_fill(&fctx, font, "10:08", GTextAlignmentCenter, FTextAnchorMiddle, 0, FPointI(72, 84));
//   fctx_deinit_context(&fctx);

// How many rows of the screen are drawn at once, and so how much memory that takes: the screen's width by this in
// bytes (an eighth of that on black & white watches). Text up to about 50 pixels high takes one go. Anything taller
// looks the same, but is drawn again for each further 64 rows.
#ifdef PBL_PLATFORM_APLITE
#define FCTX_TEXT_ROWS 48   // (it has little memory to spare)
#else
#define FCTX_TEXT_ROWS 64
#endif

// fctx_init_context, but never a crash: it takes the anti-aliasing buffer for FCTX_TEXT_ROWS, or as many as
// there's memory for (halving down to 8; the vendored fctx), and only if not even 8 rows fit falls
// back to black & white (1 bit per pixel) for this frame. False if even that fails.
bool fctx_text_begin(FContext *fctx, GContext *ctx);

// One piece of text, turned by `rot` (TRIG_MAX_ANGLE = a full turn) about `offset`. The buffer goes where the
// text is, and to the rest of it in turn if it's taller. Everything after fctx_text_begin has to be drawn with this.
void fctx_text_fill(FContext *fctx, FFont *font, const char *text, GTextAlignment align,
                    FTextAnchor anchor, uint32_t rot, FPoint offset);
