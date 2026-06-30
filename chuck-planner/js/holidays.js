/* Dutch public holidays (+ a few commonly-marked observances) for any year.
 * Returns a map { 'YYYY-MM-DD': { name, official } }.
 * Easter is computed with the anonymous Gregorian "computus" algorithm,
 * and movable feasts are derived from it. Matches the labelling style used
 * in the Chuck Studios plannings (uppercase names, e.g. "EASTER MONDAY"). */
const Holidays = (() => {
  function easterSunday(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=March, 4=April
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(year, month - 1, day);
  }

  function iso(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  function addDays(d, n) {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  }

  // Kingsday is 27 April, but moved to 26 April when the 27th is a Sunday.
  function kingsday(year) {
    let d = new Date(year, 3, 27);
    if (d.getDay() === 0) d = new Date(year, 3, 26);
    return d;
  }

  function forYear(year) {
    const map = {};
    const add = (d, name, official = true) => { map[iso(d)] = { name, official }; };

    const easter = easterSunday(year);
    add(new Date(year, 0, 1), 'NEW YEARS DAY');
    add(addDays(easter, -2), 'GOOD FRIDAY', false);   // not an official day off in NL
    add(easter, 'EASTER SUNDAY');
    add(addDays(easter, 1), 'EASTER MONDAY');
    add(kingsday(year), 'KINGSDAY');
    add(new Date(year, 4, 5), 'LIBERATION DAY', year % 5 === 0); // official day off every 5 yrs
    add(addDays(easter, 39), 'ASCENSION DAY');
    add(addDays(easter, 49), 'WHIT SUNDAY');
    add(addDays(easter, 50), 'WHIT MONDAY');
    add(new Date(year, 11, 25), 'CHRISTMAS');
    add(new Date(year, 11, 26), 'SECOND CHRISTMAS DAY');
    return map;
  }

  // Build a map covering every year touched by [startISO, endISO].
  function forRange(startISO, endISO) {
    const y0 = parseInt(startISO.slice(0, 4), 10);
    const y1 = parseInt(endISO.slice(0, 4), 10);
    let map = {};
    for (let y = y0 - 1; y <= y1 + 1; y++) map = { ...map, ...forYear(y) };
    return map;
  }

  return { forYear, forRange };
})();

if (typeof module !== 'undefined') module.exports = Holidays;
