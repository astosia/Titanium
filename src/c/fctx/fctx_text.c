#include <pebble.h>
#if !(defined(PBL_PLATFORM_APLITE) && defined(FCTX_NO_APLITE))
#include "fctx_text.h"
#include <stdlib.h>

bool fctx_text_begin(FContext *fctx, GContext *ctx) {
  fctx_set_max_rows(FCTX_TEXT_ROWS);
#ifdef PBL_COLOR
  fctx_enable_aa(true);
#endif
  fctx_init_context(fctx, ctx);
  if (!fctx->flag_buffer) {
    fctx->gctx = NULL;   // so a stray fctx_deinit_context won't free a buffer that doesn't exist
#ifdef PBL_COLOR
    APP_LOG(APP_LOG_LEVEL_WARNING, "fctx: no memory for anti-aliased text (%d bytes free), drawing without",
            (int)heap_bytes_free());
    fctx_enable_aa(false);
    fctx_init_context(fctx, ctx);
    if (!fctx->flag_buffer) {
      fctx->gctx = NULL;
      fctx_enable_aa(true);
      return false;
    }
#else
    return false;
#endif
  }
  fctx_set_color_bias(fctx, 0);
  return true;
}

// Draws the text's part in `rows` rows from y
static void prv_fill_rows(FContext *fctx, FFont *font, const char *text, GTextAlignment align, FTextAnchor anchor, int y, int rows) {
  fctx->band_y = y;
  fctx->band_h = rows;
  fctx_begin_fill(fctx);
  fctx_draw_string(fctx, text, font, align, anchor);
  fctx_end_fill(fctx);
}

void fctx_text_fill(FContext *fctx, FFont *font, const char *text, GTextAlignment align,
                    FTextAnchor anchor, uint32_t rot, FPoint offset) {
  fctx_set_rotation(fctx, rot);
  fctx_set_offset(fctx, offset);
  int band = fctx_band_rows(fctx), h = fctx->flag_bounds.size.h;

  // Where the text's likely to start: its baseline, less the capitals and an accent over them. Being wrong costs
  // another go at drawing it, below, not any of the text
  fixed_t above = anchor == FTextAnchorTop ? font->ascent : anchor == FTextAnchorMiddle ? font->ascent / 2 :
                  anchor == FTextAnchorCapTop ? font->cap_height : anchor == FTextAnchorCapMiddle ? font->cap_height / 2 :
                  anchor == FTextAnchorBottom ? font->descent : 0;
  above -= font->cap_height + font->units_per_em / 3;
  int first = FIXED_TO_INT(offset.y + above * fctx->transform_scale_to.y / abs(fctx->transform_scale_from.y));
  if (first > h - band) { first = h - band; }
  if (first < 0) { first = 0; }
  prv_fill_rows(fctx, font, text, align, anchor, first, band);

  // And now it's known where it is. Any that was outside those rows:
  int top = FIXED_TO_INT(fctx->extent_min.y) - 1, bottom = FIXED_TO_INT(fctx->extent_max.y) + 1;
  if (top < 0) { top = 0; }
  if (bottom > h - 1) { bottom = h - 1; }
  for (int y = top; y < first; y += band) {
    prv_fill_rows(fctx, font, text, align, anchor, y, first - y < band ? first - y : band);
  }
  for (int y = first + band; y <= bottom; y += band) {
    prv_fill_rows(fctx, font, text, align, anchor, y, band);
  }
  fctx->band_h = band;
}
#endif
