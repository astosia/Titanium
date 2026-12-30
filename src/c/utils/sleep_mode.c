#include "sleep_mode.h"
#include "messages.h"

// Pebble Health says "asleep" about an hour after someone nods off, and "awake" after 11 to 14 minutes of moving
// about in a row. It has to say awake this many minutes running, too, so one odd minute doesn't count.
#define AWAKE_CHECKS 3
#define TELL_AGAIN (10 * SECONDS_PER_MINUTE)   // to the phone, at the soonest

static bool s_on, s_checked;
static int s_mode, s_awake_checks;
static time_t s_since;
static bool s_told;                   // what the phone was last told: awake, until it's told
static time_t s_told_at;
static bool s_failed;

static bool prv_health_says_asleep(void) {
#ifdef PBL_HEALTH
  return (health_service_peek_current_activities() & (HealthActivitySleep | HealthActivityRestfulSleep)) != 0;
#else
  return false;
#endif
}

static bool prv_should_be_on(int mode, int start, int end) {
  if (mode == SLEEP_IN_QUIET_TIME) { return quiet_time_is_active(); }
  if (mode == SLEEP_AT_SET_HOURS) {
    time_t now = time(NULL);
    int hour = localtime(&now)->tm_hour;
    return start <= end ? hour >= start && hour < end : hour >= start || hour < end;   // (past midnight)
  }
  if (mode != SLEEP_WHEN_ASLEEP) { return false; }
  if (prv_health_says_asleep()) {
    s_awake_checks = 0;
    return true;
  }
  return s_on && s_mode == mode && ++s_awake_checks < AWAKE_CHECKS;
}

bool sleep_mode_check(int mode, int start, int end) {
  bool on = prv_should_be_on(mode, start, end), changed = !s_checked || on != s_on;
  if (on && changed) { s_since = time(NULL); }
  if (on != s_on) { s_awake_checks = 0; }
  s_on = on;
  s_mode = mode;
  s_checked = true;
  return changed;
}

bool sleep_mode_on(void) { return s_on; }
time_t sleep_mode_since(void) { return s_since; }

void sleep_mode_tell_phone(uint32_t key) {
  if (s_told == s_on || !connection_service_peek_pebble_app_connection()) { return; }
  if (s_failed && time(NULL) - s_told_at < TELL_AGAIN) { return; }
  if (messages_request(key, s_on)) {  // (if not, the outbox is busy: next minute)
    s_told = s_on;
    s_told_at = time(NULL);
    s_failed = false;
  }
}

void sleep_mode_phone_sent(void) {
  if (s_on && s_told && time(NULL) - s_told_at >= TELL_AGAIN) { s_told = false; }
}

// It may have been this message, so the phone is told again (and doesn't mind hearing it twice)
void sleep_mode_message_failed(DictionaryIterator *iter, AppMessageResult reason, void *context) {
  if (!s_told_at) { return; }         // (never told anything: sleep mode isn't used)
  s_told = !s_on;
  s_failed = true;
}
