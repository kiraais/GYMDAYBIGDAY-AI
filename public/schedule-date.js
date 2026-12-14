export const PAST_SCHEDULE_MESSAGE = 'You cannot schedule a workout on a past date. Please select today or a future date.';
export const DEFAULT_TIME_ZONE = 'Asia/Manila';

export function scheduleToday(timeZone = DEFAULT_TIME_ZONE, now = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = type => parts.find(item => item.type === type).value;
  return [part('year'), part('month'), part('day')].join('-');
}
