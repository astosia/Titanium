#include <pebble.h>
#include "date_names.h"

// At most three letters each, with no full stops, or they won't fit the date window. The two text lines, and
// the window with the month alone, have room for longer: LONG_MONTHS, as Monologue writes them, where that's different. English is first: it's for
// any other language too. src/pkjs/date_names.json, for the preview, must match (tools/README.md).
typedef struct {
  char language[3];
  const char *weekdays, *months;   // Sunday first, a space between
  const char *week;                // before a week number
} DateNames;

static const DateNames NAMES[] = {
  { "en", "SUN MON TUE WED THU FRI SAT",
    "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC", "WK" },
  { "es", "DOM LUN MAR MIÉ JUE VIE SÁB",
    "ENE FEB MAR ABR MAY JUN JUL AGO SEP OCT NOV DIC", "SEM" },
  { "fr", "DIM LUN MAR MER JEU VEN SAM",
    "JAN FÉV MAR AVR MAI JUN JUL AOÛ SEP OCT NOV DÉC", "SEM" },
  { "de", "SON MON DIE MIT DON FRE SAM",
    "JAN FEB MÄR APR MAI JUN JUL AUG SEP OKT NOV DEZ", "KW" },
  { "it", "DOM LUN MAR MER GIO VEN SAB",
    "GEN FEB MAR APR MAG GIU LUG AGO SET OTT NOV DIC", "SET" },
  { "pt", "DOM SEG TER QUA QUI SEX SÁB",
    "JAN FEV MAR ABR MAI JUN JUL AGO SET OUT NOV DEZ", "SEM" },
  { "sv", "SÖN MÅN TIS ONS TOR FRE LÖR",
    "JAN FEB MAR APR MAJ JUN JUL AUG SEP OKT NOV DEC", "V" },
  { "da", "SØN MAN TIR ONS TOR FRE LØR",
    "JAN FEB MAR APR MAJ JUN JUL AUG SEP OKT NOV DEC", "UGE" },
  { "no", "SØN MAN TIR ONS TOR FRE LØR",
    "JAN FEB MAR APR MAI JUN JUL AUG SEP OKT NOV DES", "UKE" },
  { "fi", "SU MA TI KE TO PE LA",
    "TAM HEL MAA HUH TOU KES HEI ELO SYY LOK MAR JOU", "VK" },
  { "nl", "ZO MA DI WO DO VR ZA",
    "JAN FEB MRT APR MEI JUN JUL AUG SEP OKT NOV DEC", "WK" },
};

static const struct { char language[3]; const char *months; } LONG_MONTHS[] = {
  { "nl", "JAN. FEB. MRT. APR. MEI JUN. JUL. AUG. SEP. OKT. NOV. DEC." },
  { "da", "JAN. FEB. MAR. APR. MAJ JUN. JUL. AUG. SEP. OKT. NOV. DEC." },
  { "no", "JAN. FEB. MAR. APR. MAI JUN. JUL. AUG. SEP. OKT. NOV. DES." },
  { "fi", "TAMMI. HELMI. MAALIS. HUHTI. TOUKO. KESÄ. HEINÄ. ELO. SYYS. LOKA. MARRAS. JOULU." },
};

static const DateNames *prv_names(const char *language) {
  if (strncmp(language, "nb", 2) == 0) { language = "no"; }   // (Norwegian has two codes)
  for (size_t i = 0; i < ARRAY_LENGTH(NAMES); i++) {
    if (strncmp(language, NAMES[i].language, 2) == 0) { return &NAMES[i]; }
  }
  return &NAMES[0];
}

// The nth word of `words`
static void prv_word(const char *words, int n, char out[DATE_NAME_SIZE]) {
  for (; n > 0 && *words; words++) { if (*words == ' ') { n--; } }
  int length = 0;
  while (words[length] && words[length] != ' ' && length < DATE_NAME_SIZE - 1) { length++; }
  memcpy(out, words, length);
  out[length] = '\0';
}

void date_weekday(const char *language, int weekday, char out[DATE_NAME_SIZE]) { prv_word(prv_names(language)->weekdays, weekday, out); }
void date_month(const char *language, int month, char out[DATE_NAME_SIZE]) { prv_word(prv_names(language)->months, month, out); }
void date_month_long(const char *language, int month, char out[DATE_NAME_SIZE]) {
  const char *code = prv_names(language)->language;
  for (size_t i = 0; i < ARRAY_LENGTH(LONG_MONTHS); i++) {
    if (strcmp(code, LONG_MONTHS[i].language) == 0) { prv_word(LONG_MONTHS[i].months, month, out); return; }
  }
  date_month(language, month, out);
}
void date_week_word(const char *language, char out[DATE_NAME_SIZE]) { prv_word(prv_names(language)->week, 0, out); }

// ISO week number: weeks start on Monday and week 1 is the one with the year's first Thursday
static bool prv_is_leap(int year) { return (year % 4 == 0 && year % 100 != 0) || year % 400 == 0; }
static int prv_weeks_in_year(int year) {   // 53 if 1 January is a Thursday, or a Wednesday in a leap year
  int y = year - 1;
  int jan1 = (1 + 5 * (y % 4) + 4 * (y % 100) + 6 * (y % 400)) % 7;   // 0 = Sunday
  return (jan1 == 4 || (jan1 == 3 && prv_is_leap(year))) ? 53 : 52;
}
int date_iso_week(const struct tm *t) {
  int year = t->tm_year + 1900;
  int week = (t->tm_yday - (t->tm_wday + 6) % 7 + 10) / 7;
  if (week < 1) { return prv_weeks_in_year(year - 1); }
  return week > prv_weeks_in_year(year) ? 1 : week;
}
