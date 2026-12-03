/**
 * Timezone-aware date & reminder scheduling utilities using standard Intl APIs.
 */

function isValidTimeZone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function getDefaultTimeZone() {
  const configured = process.env.DEFAULT_TIMEZONE || 'Asia/Kolkata';
  return isValidTimeZone(configured) ? configured : 'Asia/Kolkata';
}

function getDefaultReminderTime() {
  const raw = process.env.FOLLOW_UP_REMINDER_TIME || '09:00';
  return /^\d{2}:\d{2}$/.test(raw) ? raw : '09:00';
}

/**
 * Returns YYYY-MM-DD in the specified IANA timezone for a given Date.
 */
function getDateStringInTimeZone(date = new Date(), timeZone = getDefaultTimeZone()) {
  const d = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);

  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Converts a local calendar date (YYYY-MM-DD) and wall-clock time (HH:MM)
 * in a given IANA timezone to the exact UTC Date.
 */
function computeScheduledAtUtc(
  dateStr,
  timeStr = getDefaultReminderTime(),
  timeZone = getDefaultTimeZone()
) {
  const [year, month, day] = String(dateStr).split('-').map(Number);
  const [hour, minute] = String(timeStr).split(':').map(Number);

  // Initial UTC guess
  const utcGuessMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  // Determine the timezone offset at that instant
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const getLocalMs = (ms) => {
    const parts = formatter.formatToParts(new Date(ms));
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const h = map.hour === '24' ? 0 : Number(map.hour);
    return Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      h,
      Number(map.minute),
      Number(map.second),
      0
    );
  };

  const offsetMs = getLocalMs(utcGuessMs) - utcGuessMs;
  let adjustedMs = utcGuessMs - offsetMs;

  // Second pass handles DST boundaries accurately
  const offsetMs2 = getLocalMs(adjustedMs) - adjustedMs;
  if (offsetMs2 !== offsetMs) {
    adjustedMs = utcGuessMs - offsetMs2;
  }

  return new Date(adjustedMs);
}

module.exports = {
  isValidTimeZone,
  getDefaultTimeZone,
  getDefaultReminderTime,
  getDateStringInTimeZone,
  computeScheduledAtUtc,
};
