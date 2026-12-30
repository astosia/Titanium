#include "face_cache.h"
#define FACE_CACHE_OWN_QUICK_VIEW   // (prv_face_update_proc's key says it)

// Aplite hasn't the 3KB to spare for a copy of the screen, but a dial is mostly background, so
// there only the rest is kept: about 0.5 to 1.5KB for ticks and text. As a list of
//   how many background bytes to pass over, how many others follow, those bytes
// (No layer_get_unobstructed_bounds there, nor Quick View to need it.)
#ifdef PBL_PLATFORM_APLITE
#define APLITE_HEAP_MARGIN 640   // the hands need some to draw with: less only means more, smaller bands

static uint8_t *s_cache;
static size_t s_size;
static uint8_t s_background;
static bool s_valid, s_fast;
static uint32_t s_key;

// Lists the screen into `out`, or with NULL only counts the bytes that takes
static size_t prv_list(const GBitmap *fb, uint8_t *out) {
  GSize size = gbitmap_get_bounds(fb).size;
  const uint8_t *data = gbitmap_get_data(fb);
  int stride = gbitmap_get_bytes_per_row(fb), row_bytes = size.w / 8;
  size_t n = 0, count_at = 0;
  int skip = 0, count = 0;
  for (int y = 0; y < size.h; y++) {
    for (int x = 0; x < row_bytes; x++) {
      uint8_t v = data[y * stride + x];
      if (v == s_background && count == 0 && skip < 255) {
        skip++;
        continue;
      }
      if (v == s_background && count > 0) {   // the end of a run
        if (out) { out[count_at] = count; }
        count = 0;
        skip = 1;
        continue;
      }
      if (count == 0) {   // a new one (of background itself after 255 to pass over)
        if (out) { out[n] = skip; }
        count_at = n + 1;
        n += 2;
        skip = 0;
      }
      if (out) { out[n] = v; }
      n++;
      if (++count == 255) {
        if (out) { out[count_at] = count; }
        count = 0;
      }
    }
  }
  if (count && out) { out[count_at] = count; }
  return n;
}

bool face_cache_restore(GContext *ctx, Layer *layer, uint32_t key) {
  s_fast = false;
  if (s_cache && s_valid && s_key == key) {
    GBitmap *fb = graphics_capture_frame_buffer(ctx);
    if (fb) {
      GSize size = gbitmap_get_bounds(fb).size;
      uint8_t *data = gbitmap_get_data(fb);
      int stride = gbitmap_get_bytes_per_row(fb), row_bytes = size.w / 8, x = 0, y = 0;
      memset(data, s_background, stride * size.h);
      const uint8_t *p = s_cache, *end = s_cache + s_size;
      while (p < end) {
        x += *p++;
        for (int count = *p++; count > 0; count--, x++) {
          while (x >= row_bytes) {
            x -= row_bytes;
            y++;
          }
          data[y * stride + x] = *p++;
        }
      }
      graphics_release_frame_buffer(ctx, fb);
      s_fast = true;
      return true;
    }
  }
  face_cache_deinit();   // a full redraw, which needs the memory
  return false;
}

bool face_cache_fast_frame(void) { return s_fast; }

void face_cache_when_short(bool (*free_some)(void)) { }   // (nothing to free: it has no fctx fonts to spare)

void face_cache_save(GContext *ctx, Layer *layer, uint32_t key) {
  if (s_fast) { return; }
  GBitmap *fb = graphics_capture_frame_buffer(ctx);
  if (!fb) { return; }
  // the background is whichever of black and white there's more of
  GSize size = gbitmap_get_bounds(fb).size;
  const uint8_t *data = gbitmap_get_data(fb);
  int stride = gbitmap_get_bytes_per_row(fb), black = 0, white = 0;
  for (int y = 0; y < size.h; y++) {
    for (int x = 0; x < size.w / 8; x++) {
      black += data[y * stride + x] == 0x00;
      white += data[y * stride + x] == 0xFF;
    }
  }
  s_background = white > black ? 0xFF : 0x00;
  size_t bytes = prv_list(fb, NULL);
  if (heap_bytes_free() > bytes + APLITE_HEAP_MARGIN) { s_cache = malloc(bytes); }
  if (s_cache) {
    prv_list(fb, s_cache);
    s_size = bytes;
    s_key = key;
    s_valid = true;
  }
  graphics_release_frame_buffer(ctx, fb);
}

void face_cache_invalidate(void) { s_valid = false; }

void face_cache_deinit(void) {
  free(s_cache);
  s_cache = NULL;
  s_valid = false;
  s_fast = false;
}
#else

static uint8_t *s_cache;          // the screen's bytes, row after row, or runs of a colour
static bool s_runs;               // it's runs
static bool s_valid;              // false as soon as anything but a moving layer needs redrawing
static bool s_fast;               // this frame only redraws the moving layers
static uint32_t s_key;            // the face's key when it was saved
#ifndef FACE_CACHE_OWN_QUICK_VIEW
static GRect s_unobstructed;      // Quick View state when it was saved
#endif
static bool (*s_free_some)(void);

// Bytes [*start, *start+len) of a screen row (round screens' rows are shorter at top and bottom)
static int prv_row(GBitmapDataRowInfo *row, int *start) {
#ifdef PBL_COLOR
  *start = row->min_x;
  return row->max_x - row->min_x + 1;
#else
  *start = row->min_x >> 3;   // 1 bit per pixel
  return (row->max_x >> 3) - *start + 1;
#endif
}

#ifdef PBL_COLOR
// A run is a byte: the colour (its low 6 bits) and in the top 2 how many pixels there are, 1 to 3. 0 there means
// the next byte is how many. Runs stop at the end of a row. Writes them to `out`, or with NULL only counts the bytes
static size_t prv_list_runs(const GBitmap *fb, int h, uint8_t *out) {
  size_t n = 0;
  int start;
  for (int y = 0; y < h; y++) {
    GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
    int left = prv_row(&row, &start);
    const uint8_t *p = row.data + start;
    while (left > 0) {
      int run = 1, most = left < 255 ? left : 255;
      while (run < most && p[run] == p[0]) { run++; }
      if (out) {
        out[n] = (p[0] & 0x3F) | (run <= 3 ? run << 6 : 0);
        if (run > 3) { out[n + 1] = run; }
      }
      n += run > 3 ? 2 : 1;
      p += run;
      left -= run;
    }
  }
  return n;
}
#endif

// Room for the saved face: a copy, or failing that runs, or failing that either with something freed first
static bool prv_make_room(const GBitmap *fb, int h, size_t copy) {
  static bool s_logged;             // once per launch: what fits (pebble logs)
  static bool s_no_help;            // freeing something wasn't enough last time
  size_t free_before = heap_bytes_free(), size = copy;
#ifdef PBL_COLOR
  size_t runs = 0;
#endif
  for (int attempt = 0; attempt < 2 && !s_cache; attempt++) {
    if (attempt == 1 && (s_no_help || !s_free_some || !s_free_some())) { break; }
    s_runs = false;
    size = copy;
    if (heap_bytes_free() >= size + FACE_CACHE_HEAP_MARGIN) { s_cache = malloc(size); }
#ifdef PBL_COLOR
    if (!s_cache) {
      if (!runs) { runs = prv_list_runs(fb, h, NULL); }
      size = runs;
      if (heap_bytes_free() >= size + FACE_CACHE_HEAP_MARGIN) { s_cache = malloc(size); }
      s_runs = s_cache != NULL;
    }
#endif
    if (attempt == 1) { s_no_help = !s_cache; }
  }
  if (!s_logged) {
    s_logged = true;
    APP_LOG(APP_LOG_LEVEL_INFO, "saved face: %s (%d bytes, %d free)", !s_cache ? "no room" : s_runs ? "runs" : "on",
            (int)size, (int)free_before);
  }
  return s_cache != NULL;
}

// Copies the screen into the saved face (save) or the saved face back onto the screen
static bool prv_copy(GContext *ctx, bool save) {
  GBitmap *fb = graphics_capture_frame_buffer(ctx);
  if (!fb) { return false; }
  int h = gbitmap_get_bounds(fb).size.h;
  int start;
  if (save && !s_cache) {
    size_t total = 0;
    for (int y = 0; y < h; y++) {
      GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
      total += prv_row(&row, &start);
    }
    if (!prv_make_room(fb, h, total)) {
      graphics_release_frame_buffer(ctx, fb);
      return false;
    }
  }
  uint8_t *p = s_cache;
#ifdef PBL_COLOR
  if (s_runs) {
    if (save) { prv_list_runs(fb, h, s_cache); }
    for (int y = 0; !save && y < h; y++) {
      GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
      int left = prv_row(&row, &start);
      uint8_t *to = row.data + start;
      while (left > 0) {
        uint8_t v = *p++;
        int run = v >> 6;
        if (!run) { run = *p++; }
        v |= 0xC0;
        left -= run;
        while (run--) { *to++ = v; }
      }
    }
    graphics_release_frame_buffer(ctx, fb);
    return true;
  }
#endif
  for (int y = 0; y < h; y++) {
    GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
    int len = prv_row(&row, &start);
    if (save) { memcpy(p, row.data + start, len); }
    else      { memcpy(row.data + start, p, len); }
    p += len;
  }
  graphics_release_frame_buffer(ctx, fb);
  return true;
}

void face_cache_when_short(bool (*free_some)(void)) { s_free_some = free_some; }

bool face_cache_restore(GContext *ctx, Layer *layer, uint32_t key) {
  s_fast = s_cache && s_valid && s_key == key;
#ifndef FACE_CACHE_OWN_QUICK_VIEW
  GRect unobstructed = layer_get_unobstructed_bounds(layer);
  s_fast = s_fast && grect_equal(&unobstructed, &s_unobstructed);
#endif
  if (s_fast) {
    if (prv_copy(ctx, false)) { return true; }
    s_fast = false;
  }
  // a full redraw: let the old saved face go first, so the face's drawing gets the memory
  if (s_cache) {
    free(s_cache);
    s_cache = NULL;
  }
  s_valid = false;
  return false;
}

bool face_cache_fast_frame(void) {
  return s_fast;
}

void face_cache_save(GContext *ctx, Layer *layer, uint32_t key) {
  if (s_fast) { return; }   // (a restored frame: nothing new to save)
  if (prv_copy(ctx, true)) {
    s_valid = true;
    s_key = key;
#ifndef FACE_CACHE_OWN_QUICK_VIEW
    s_unobstructed = layer_get_unobstructed_bounds(layer);
#endif
  }
}

void face_cache_invalidate(void) {
  s_valid = false;
}

void face_cache_deinit(void) {
  if (s_cache) {
    free(s_cache);
    s_cache = NULL;
  }
  s_valid = false;
  s_fast = false;
}
#endif
