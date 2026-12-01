// Keep displayed timestamps consistent across browsers and server rendering.
// Europe/London automatically follows GMT and British Summer Time.
export const UK_DATE_TIME: Intl.DateTimeFormatOptions = {
  timeZone: 'Europe/London',
  day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
};
export const UK_TIME: Intl.DateTimeFormatOptions = {
  timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit',
  second: '2-digit', hour12: false,
};
export const UK_SHORT_TIME: Intl.DateTimeFormatOptions = {
  timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false,
};
