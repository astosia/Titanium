#include "backgrounds.h"

// Monologue's backgrounds (from Tangent): the same maps and the same arithmetic, so they look the same.
// Here they fill only the dial, inside the bezel, and the bezel's shadow falls on them.

#ifdef PBL_COLOR
// ---- Background pictures (colour watches) -----------------------------------------------------
// Each picture is a "map" resource made by tools/make_backgrounds.py: one byte per pixel saying
// where that pixel sits along the colours picked in settings (PicColor1-4), not what colour it
// is. At draw time a 256-entry table turns map bytes into colours, which are then dithered to
// the 64 Pebble colours, so any colours can be chosen without new images. (The same arithmetic
// is in make_backgrounds.py and modifications.js - keep all three in step.)
//
// Map resource: 8-byte header 'T', mode, width (LE16), height (LE16), kind, 0; for rainbows
// (kind 1) a 256 x 3-byte table (position, whiteness, value) follows; then width*height bytes.
// Modes: 0 = full size, 1 = half size smoothed back up, 2 = half size in 2x2 blocks, 3 = a tile.

#define PICTURE_STOPS BACKGROUND_COLOURS
#define PICTURE_HEADER_SIZE 8
#define PICTURE_TABLE_SIZE 768
#define PICTURE_READ_BYTES 4096        // of a pattern's map at a time, if there's room
#define PICTURE_MAX_ROW 260

// BackgroundStyle -> resource. 2 rose rainbow, 3.. the finishes.
static uint32_t prv_picture_resource(int style) {
  switch (style) {
    case 2: return RESOURCE_ID_BG_ROSE;
    case 3: return RESOURCE_ID_BG_SUNBURST;
    case 4: return RESOURCE_ID_BG_HAMMERED;
    case 6: return RESOURCE_ID_BG_FUME;
    case 7: return RESOURCE_ID_BG_ENAMEL;
    case 9: return RESOURCE_ID_BG_TEXTURED;
    default: return 0;   // includes 1, 5 and 8 (painted rainbow, wave and lacquer: not in this face): flat colour
  }
}

typedef struct { int r, g, b; } PicRGB;

static PicRGB prv_pic_rgb(GColor c) {
  PicRGB o = { ((c.argb >> 4) & 3) * 85, ((c.argb >> 2) & 3) * 85, (c.argb & 3) * 85 };
  return o;
}

// a + (b - a) * num / den, rounding towards a
static int prv_pic_step(int a, int b, int num, int den) {
  return b >= a ? a + (b - a) * num / den : a - (a - b) * num / den;
}

// Integer HSV: h 0..1535 (6 x 256), s and v 0..255
static void prv_pic_to_hsv(PicRGB c, int *h, int *s, int *v) {
  int mx = c.r > c.g ? (c.r > c.b ? c.r : c.b) : (c.g > c.b ? c.g : c.b);
  int mn = c.r < c.g ? (c.r < c.b ? c.r : c.b) : (c.g < c.b ? c.g : c.b);
  int d = mx - mn;
  *v = mx;
  *s = mx ? d * 255 / mx : 0;
  if (d == 0) { *h = 0; return; }
  int hh;
  if (mx == c.r)      { hh = c.g >= c.b ? 256 * (c.g - c.b) / d : 1536 - 256 * (c.b - c.g) / d; }
  else if (mx == c.g) { hh = c.b >= c.r ? 512 + 256 * (c.b - c.r) / d : 512 - 256 * (c.r - c.b) / d; }
  else                { hh = c.r >= c.g ? 1024 + 256 * (c.r - c.g) / d : 1024 - 256 * (c.g - c.r) / d; }
  *h = hh % 1536;
}

static PicRGB prv_pic_from_hsv(int h, int s, int v) {
  int region = h / 256, f = h % 256;
  int p = v * (255 - s) / 255;
  int q = v * (255 - s * f / 256) / 255;
  int t = v * (255 - s * (256 - f) / 256) / 255;
  PicRGB o;
  switch (region) {
    case 0:  o.r = v; o.g = t; o.b = p; break;
    case 1:  o.r = q; o.g = v; o.b = p; break;
    case 2:  o.r = p; o.g = v; o.b = t; break;
    case 3:  o.r = p; o.g = q; o.b = v; break;
    case 4:  o.r = t; o.g = p; o.b = v; break;
    default: o.r = v; o.g = p; o.b = q; break;
  }
  return o;
}

// num/den of the way from colour a to b, going round the colour wheel the short way
static PicRGB prv_pic_blend(PicRGB a, PicRGB b, int num, int den) {
  int ha, sa, va, hb, sb, vb;
  prv_pic_to_hsv(a, &ha, &sa, &va);
  prv_pic_to_hsv(b, &hb, &sb, &vb);
  if (sa == 0) { ha = hb; }
  if (sb == 0) { hb = ha; }
  int dh = hb - ha;
  if (dh > 768) { dh -= 1536; } else if (dh < -768) { dh += 1536; }
  int h = dh >= 0 ? ha + dh * num / den : ha - (-dh) * num / den;
  h = (h + 1536) % 1536;
  return prv_pic_from_hsv(h, prv_pic_step(sa, sb, num, den), prv_pic_step(va, vb, num, den));
}

// Fills lut[256][3] with each map byte's colour as 0..48 per channel (ready to dither).
static bool prv_build_picture_lut(uint8_t (*lut)[3], int style, const GColor *colours, ResHandle handle) {
  PicRGB stops[PICTURE_STOPS];
  for (int i = 0; i < PICTURE_STOPS; i++) { stops[i] = prv_pic_rgb(colours[i]); }
  // finishes ramp shadow -> main -> highlight; the shadow is black, except for sunburst, whose
  // colour 2 is its shadow (it only runs shadow -> main)
  PicRGB shadow = { 0, 0, 0 };
  if (style == 3) { shadow = stops[1]; }
  uint8_t chunk[48];   // rainbow table, read 16 entries at a time
  for (int b = 0; b < 256; b++) {
    PicRGB c;
    if (style >= 3) {
      // finishes: shadow (0) -> main colour (128) -> highlight (255)
      if (b <= 128) {
        c.r = prv_pic_step(shadow.r, stops[0].r, b, 128);
        c.g = prv_pic_step(shadow.g, stops[0].g, b, 128);
        c.b = prv_pic_step(shadow.b, stops[0].b, b, 128);
      } else {
        c.r = prv_pic_step(stops[0].r, stops[1].r, b - 128, 127);
        c.g = prv_pic_step(stops[0].g, stops[1].g, b - 128, 127);
        c.b = prv_pic_step(stops[0].b, stops[1].b, b - 128, 127);
      }
    } else {
      if (b % 16 == 0 &&
          resource_load_byte_range(handle, PICTURE_HEADER_SIZE + b * 3, chunk, sizeof(chunk)) != sizeof(chunk)) {
        return false;
      }
      int pos = chunk[(b % 16) * 3], white = chunk[(b % 16) * 3 + 1], value = chunk[(b % 16) * 3 + 2];
      // rose: left side via stop2, right side via stop3, to stop4
      PicRGB mid = pos >= 128 ? stops[2] : stops[1];
      int q = pos & 127;
      c = (2 * q <= 127) ? prv_pic_blend(stops[0], mid, 2 * q, 127)
                         : prv_pic_blend(mid, stops[3], 2 * q - 127, 127);
      c.r = (c.r + (255 - c.r) * white / 255) * value / 255;
      c.g = (c.g + (255 - c.g) * white / 255) * value / 255;
      c.b = (c.b + (255 - c.b) * white / 255) * value / 255;
    }
    lut[b][0] = (c.r * 48 + 127) / 255;
    lut[b][1] = (c.g * 48 + 127) / 255;
    lut[b][2] = (c.b * 48 + 127) / 255;
  }
  return true;
}

static const uint8_t PICTURE_BAYER[4][4] = { { 0, 8, 2, 10 }, { 12, 4, 14, 6 }, { 3, 11, 1, 9 }, { 15, 7, 13, 5 } };

// A pattern's map, and the row(s) of it that a row of the screen is made from
typedef struct {
  ResHandle handle;
  uint32_t data_offset;
  int mode, w, h;
  uint8_t *rows;                      // some of its rows, read in one go: each read is slow, however short
  int room, first, count;             // how many there's room for, and which they are
} PictureMap;
typedef struct { const uint8_t *a, *b; } PictureRow;

// Rows `low` to `high` (at most one more) of the map, both in memory. They're wanted in order, down the screen
static const uint8_t *prv_rows(PictureMap *map, int low, int high) {
  if (low < map->first || high >= map->first + map->count) {
    map->first = low;
    map->count = map->h - low < map->room ? map->h - low : map->room;
    resource_load_byte_range(map->handle, map->data_offset + low * map->w, map->rows, map->count * map->w);
  }
  return map->rows + (low - map->first) * map->w;
}

static void prv_load_row(PictureMap *map, int y, PictureRow *row) {
  int src_y = map->mode == 0 ? y : (map->mode == 3 ? y % map->h : y >> 1);
  if (src_y >= map->h) { src_y = map->h - 1; }
  if (map->mode == 1) {
    int k2 = (y & 1) ? src_y + 1 : src_y - 1;
    if (k2 < 0) { k2 = 0; }
    if (k2 >= map->h) { k2 = map->h - 1; }
    const uint8_t *both = prv_rows(map, src_y < k2 ? src_y : k2, src_y < k2 ? k2 : src_y);
    row->a = src_y <= k2 ? both : both + map->w;
    row->b = k2 <= src_y ? both : both + map->w;
  } else {
    row->a = row->b = prv_rows(map, src_y, src_y);
  }
}

// The map's value at x in a row that's been loaded
static int prv_map_value(const PictureMap *map, const PictureRow *row, int x) {
  int last = map->w - 1;
  if (map->mode == 0) { return row->a[x <= last ? x : last]; }
  if (map->mode == 3) { return row->a[x % map->w]; }
  int j = x >> 1;
  if (j > last) { j = last; }
  if (map->mode == 2) { return row->a[j]; }
  // mode 1: half size, smoothed back up (weights 3:1 each way)
  int j2 = (x & 1) ? j + 1 : j - 1;
  if (j2 < 0) { j2 = 0; }
  if (j2 > last) { j2 = last; }
  int near = 3 * row->a[j] + row->b[j];
  int far = 3 * row->a[j2] + row->b[j2];
  return (3 * near + far + 8) >> 4;
}

// Where the bezel's pattern at x (or y) comes from, on a screen `size` across: nearer the middle, so it's bigger
static int prv_bezel_from(int x, int size) { return size / 2 + (x - size / 2) * 100 / BEZEL_PATTERN_SIZE; }

static bool prv_in_raised(const BackgroundRaised *raised, int x, int y) {
  const GRect *r = &raised->rect;
  int left = x - r->origin.x, top = y - r->origin.y, right = r->size.w - 1 - left, bottom = r->size.h - 1 - top;
  if (left < 0 || top < 0 || right < 0 || bottom < 0) { return false; }
  int corner = raised->corner, in_x = corner - (left < right ? left : right), in_y = corner - (top < bottom ? top : bottom);
  return in_x <= 0 || in_y <= 0 || in_x * in_x + in_y * in_y <= corner * corner + corner;   // (or it's in a corner)
}

// Draws background picture `style` straight into the frame buffer, one row at a time. The
// colour table and the rows being read (1.2 to 5KB) are allocated here and freed before returning, so
// nothing is held while the text layers need fctx's full-screen buffer. Returns false (and the
// caller fills with the flat colour) if the resource is missing or wrong, or memory is short.
bool background_draw(GContext *ctx, BackgroundPart part, int style, const GColor *colours, GColor flat,
                     BackgroundSpan span, const BackgroundRaised raised[2]) {
  uint32_t resource_id = prv_picture_resource(style);
  PictureMap map = { .handle = resource_id ? resource_get_handle(resource_id) : NULL };
  if (!map.handle) {
    return false;
  }
  uint8_t header[PICTURE_HEADER_SIZE];
  if (resource_load_byte_range(map.handle, 0, header, sizeof(header)) != sizeof(header) || header[0] != 'T') {
    return false;
  }
  map.mode = header[1];
  map.w = header[2] | (header[3] << 8);
  map.h = header[4] | (header[5] << 8);
  map.data_offset = PICTURE_HEADER_SIZE + (header[6] ? PICTURE_TABLE_SIZE : 0);
  if (map.w <= 0 || map.h <= 0 || map.w > PICTURE_MAX_ROW ||
      resource_size(map.handle) != map.data_offset + (uint32_t)(map.w * map.h)) {
    APP_LOG(APP_LOG_LEVEL_WARNING, "background %d: bad picture resource", style);
    return false;
  }

  uint8_t (*lut)[3] = malloc(256 * 3);
  for (int bytes = PICTURE_READ_BYTES; !map.rows; bytes /= 2) {   // (half of what's free at the most, but at least 2 rows)
    map.room = bytes / map.w > 2 ? bytes / map.w : 2;
    if (map.room == 2 || (int)heap_bytes_free() > bytes * 2) { map.rows = malloc(map.room * map.w); }
    if (map.room == 2) { break; }
  }
  PictureRow map_row = { NULL, NULL };
  bool ok = lut && map.rows && prv_build_picture_lut(lut, style, colours, map.handle);
  GBitmap *fb = ok ? graphics_capture_frame_buffer(ctx) : NULL;
  if (fb) {
    GRect fb_bounds = gbitmap_get_bounds(fb);
    int w = fb_bounds.size.w;
    int h = fb_bounds.size.h;
    bool for_bezel = part == BACKGROUND_BEZEL || part == BACKGROUND_BEZEL_ALONE;
    for (int y = 0; y < h; y++) {
      int x0 = 0, x1 = w - 1, dial_x0, dial_x1;
      if (!span(y, 0, &dial_x0, &dial_x1)) {
        dial_x0 = w;
        dial_x1 = -1;
      }
      if (part == BACKGROUND_DIAL) {   // (one pixel beyond the dial too, for the soft edges of its shadows)
        if (!span(y, 1, &x0, &x1)) { continue; }
      } else if (part == BACKGROUND_DIAL_ONLY) {
        x0 = dial_x0;
        x1 = dial_x1;
        if (x0 > x1) { continue; }
      }
      GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
      if (x0 < row.min_x) { x0 = row.min_x; }
      if (x1 > row.max_x) { x1 = row.max_x; }
      prv_load_row(&map, for_bezel ? prv_bezel_from(y, h) : y, &map_row);
      const uint8_t *bayer = PICTURE_BAYER[y & 3];
      for (int x = x0; x <= x1; x++) {
        bool shadow = row.data[x] != flat.argb, outside = x < dial_x0 || x > dial_x1;
        if (part == BACKGROUND_DIAL) {
          if (outside && !shadow) { continue; }
        } else {
          bool on_bezel = outside || prv_in_raised(&raised[0], x, y) || prv_in_raised(&raised[1], x, y);
          if (on_bezel != for_bezel) { continue; }
        }
        if (part == BACKGROUND_BEZEL_ALONE) { shadow = false; }
        int s = prv_map_value(&map, &map_row, for_bezel ? prv_bezel_from(x, w) : x);
        int t = bayer[x & 3];
        const uint8_t *e = lut[s];
        int r = (e[0] + t) >> 4, g = (e[1] + t) >> 4, b = (e[2] + t) >> 4;
        if (shadow) {   // a step darker
          r -= r > 0;
          g -= g > 0;
          b -= b > 0;
        }
        row.data[x] = 0xC0 | (r << 4) | (g << 2) | b;
      }
    }
    graphics_release_frame_buffer(ctx, fb);
  }
  free(map.rows);
  free(lut);
  return fb != NULL;
}

// The distance from px, py to the line from 0,0 to vx, vy, squared, x 256 (so in 16ths of a pixel, squared)
static int32_t prv_sq_distance(int32_t px, int32_t py, int32_t vx, int32_t vy) {
  int32_t len = vx * vx + vy * vy, dot = px * vx + py * vy;
  if (len == 0 || dot <= 0) { return px * px * 256 + py * py * 256; }
  if (dot >= len) { return ((px - vx) * (px - vx) + (py - vy) * (py - vy)) * 256; }
  int32_t cross = px * vy - py * vx;
  return (int32_t)((int64_t)cross * cross * 256 / len);
}

void background_shade_line(GContext *ctx, GPoint from, GPoint to, int width, GPoint hub, int hub_radius) {
  GBitmap *fb = graphics_capture_frame_buffer(ctx);
  if (!fb) { return; }
  int h = gbitmap_get_bounds(fb).size.h, r = width / 2;
  if (from.y > to.y) { GPoint swap = from; from = to; to = swap; }
  int vx = to.x - from.x, vy = to.y - from.y;
  int top = from.y - r, bottom = to.y + r;
  if (hub_radius && hub.y - hub_radius < top) { top = hub.y - hub_radius; }
  if (hub_radius && hub.y + hub_radius > bottom) { bottom = hub.y + hub_radius; }
  for (int y = top; y <= bottom; y++) {
    if (y < 0 || y >= h) { continue; }
    // only the part of the row near the line
    int a = from.x, b = to.x;
    if (vy > 0) {
      int ya = y - r - from.y, yb = y + r - from.y;
      if (ya < 0) { ya = 0; }
      if (yb > vy) { yb = vy; }
      a = from.x + vx * ya / vy;
      b = from.x + vx * yb / vy;
    }
    GBitmapDataRowInfo row = gbitmap_get_data_row_info(fb, y);
    int x0 = (a < b ? a : b) - r - 1, x1 = (a < b ? b : a) + r + 1;
    bool by_hub = hub_radius && abs(y - hub.y) <= hub_radius;
    if (by_hub && hub.x - hub_radius < x0) { x0 = hub.x - hub_radius; }
    if (by_hub && hub.x + hub_radius > x1) { x1 = hub.x + hub_radius; }
    if (x0 < row.min_x) { x0 = row.min_x; }
    if (x1 > row.max_x) { x1 = row.max_x; }
    for (int x = x0; x <= x1; x++) {
      if (prv_sq_distance(x - from.x, y - from.y, vx, vy) > width * width * 64 &&
          !(by_hub && (x - hub.x) * (x - hub.x) + (y - hub.y) * (y - hub.y) <= hub_radius * (hub_radius + 1))) { continue; }
      uint8_t c = row.data[x];   // a step darker, as in the bezel's shadow
      row.data[x] = c - ((c & 0x30) ? 0x10 : 0) - ((c & 0x0C) ? 0x04 : 0) - ((c & 0x03) ? 0x01 : 0);
    }
  }
  graphics_release_frame_buffer(ctx, fb);
}
#endif
