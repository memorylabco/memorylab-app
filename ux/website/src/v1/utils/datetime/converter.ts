/**
 * Converts a local time in a given IANA timezone to its UTC equivalent.
 * Returns a "HH:mm:ss" string, or null if inputs are invalid.
 *
 * Uses the current moment's UTC offset so DST is accounted for automatically.
 * Handles sub-hour offsets (e.g. UTC+5:30, UTC+5:45).
 *
 * @param time - Local time string in "HH:mm" format (e.g. "14:00")
 * @param timezone - IANA timezone identifier (e.g. "Australia/Melbourne")
 */
export function toUtcTime(time: string, timezone: string): string | null {
  try {
    const [localHour, localMinute] = time.split(':').map(Number);
    if (isNaN(localHour) || isNaN(localMinute)) return null;

    const now = new Date();
    const localTimeStr = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);

    const [localHourNow, localMinNow] = localTimeStr.split(':').map(Number);
    const utcTotalMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
    const localTotalMinutes = localHourNow * 60 + localMinNow;

    // Offset = local - UTC, clamped to [-720, 720] to handle day boundaries
    let offsetMinutes = localTotalMinutes - utcTotalMinutes;
    if (offsetMinutes > 720) offsetMinutes -= 1440;
    if (offsetMinutes < -720) offsetMinutes += 1440;

    const utcMinutes = (((localHour * 60 + localMinute) - offsetMinutes) % 1440 + 1440) % 1440;
    const utcHour = Math.floor(utcMinutes / 60);
    const utcMin = utcMinutes % 60;
    return `${String(utcHour).padStart(2, '0')}:${String(utcMin).padStart(2, '0')}:00`;
  } catch {
    return null;
  }
}
