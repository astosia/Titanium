#include "squish.h"

#ifdef SQUISHES
// Row y of the squished screen is made of rows further down, so it can all be done in place, from the top
void squish_screen(GContext *ctx, int height, GColor below) {
  GBitmap *fb = graphics_capture_frame_buffer(ctx);
  if (!fb) { return; }
  GRect bounds = gbitmap_get_bounds(fb);
  int w = bounds.size.w, h = bounds.size.h;
  if (height < 1) { height = 1; }
  for (int y = 0; y < h; y++) {
    uint8_t *to = gbitmap_get_data_row_info(fb, y).data;
#ifdef PBL_COLOR
    if (y >= height) {
      memset(to, below.argb, w);
      continue;
    }
    // This row covers the old picture from top to bottom, where one old row is `height` units: mix those rows,
    // each by how much of it is covered
    int top = y * h, bottom = top + h, first = top / height, last = (bottom - 1) / height;
    for (int x = 0; x < w; x++) {
      int red = 0, green = 0, blue = 0;
      for (int row = first; row <= last; row++) {
        int from = row * height > top ? row * height : top;
        int until = (row + 1) * height < bottom ? (row + 1) * height : bottom;
        GColor c = (GColor) { .argb = to[(row - y) * gbitmap_get_bytes_per_row(fb) + x] };
        red += c.r * (until - from);
        green += c.g * (until - from);
        blue += c.b * (until - from);
      }
      to[x] = 0xC0 | (red + h / 2) / h << 4 | (green + h / 2) / h << 2 | (blue + h / 2) / h;
    }
#else
    if (y >= height) {
      memset(to, below.argb == GColorBlack.argb ? 0 : 0xFF, (w + 7) / 8);
      continue;
    }
    // Black & white: the nearest old row, but an odd one for an odd row and an even one for an even row,
    // which keeps grey's checkerboard
    int from = y * h / height;
    if ((from ^ y) & 1) { from += from < h - 1 ? 1 : -1; }
    memmove(to, gbitmap_get_data_row_info(fb, from).data, (w + 7) / 8);
#endif
  }
  graphics_release_frame_buffer(ctx, fb);
}

void shift_screen(GContext *ctx, int rows) {
  GBitmap *fb = graphics_capture_frame_buffer(ctx);
  if (!fb) { return; }
  int bytes = gbitmap_get_bytes_per_row(fb), h = gbitmap_get_bounds(fb).size.h;
  uint8_t *data = gbitmap_get_data(fb);
  if (rows > 0 && rows < h) { memmove(data, data + rows * bytes, (h - rows) * bytes); }
  graphics_release_frame_buffer(ctx, fb);
}
#endif
