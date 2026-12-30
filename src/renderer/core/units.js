// Everything inside Spawnroom is stored in metres. This file is the only place
// that turns metres into text and text into metres.
export const IN = 0.0254, FT = 0.3048;

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

export const UNITS = ['imperial', 'inches', 'metric'];
/** 3.8227 -> `12' 6 1/2"`, `150 1/2"` or `3.823 m`. */
export function fmt(m, units = 'imperial', { short = false } = {}) {
  if (!Number.isFinite(m)) return '-';
  const sign = m < 0 ? '-' : '';
  m = Math.abs(m);
  if (units === 'metric') {
    if (m < 0.9995) return sign + trim((m * 100).toFixed(1)) + ' cm';
    const mm = Math.round(m * 1000);
    return sign + (mm % 10 && !short ? (mm / 1000).toFixed(3) : (mm / 1000).toFixed(2)) + ' m';
  }
  const den = short ? 2 : 8;
  let n = Math.round((m / IN) * den);
  if (units === 'inches') { const w = Math.floor(n / den), k = n % den, g = k ? gcd(k, den) : 1; return `${n ? sign : ''}${[w || !k ? w : '', k ? `${k / g}/${den / g}` : ''].filter(x => x !== '').join(' ')}"`; }
  const ft = Math.floor(n / (12 * den));
  n -= ft * 12 * den;
  const whole = Math.floor(n / den), num = n % den;
  const g = num ? gcd(num, den) : 1;
  const frac = num ? `${num / g}/${den / g}` : '';
  const inches = [whole || !frac ? String(whole) : '', frac].filter(Boolean).join(' ');
  if (!ft) return `${sign}${inches}"`;
  if (!whole && !frac) return `${sign}${ft}'`;
  return `${sign}${ft}' ${inches}"`;
}
const trim = s => s.replace(/\.0+$/, '');

/** Item sizes read better in plain inches (or cm) than in feet. */
export function fmtSmall(m, units = 'imperial') {
  if (units === 'metric') return trim((m * 100).toFixed(1)) + ' cm';
  let n = Math.round((Math.abs(m) / IN) * 8); const w = Math.floor(n / 8), k = n % 8, g = k ? gcd(k, 8) : 1;
  return (m < 0 && n ? '-' : '') + [w || !k ? w : '', k ? `${k / g}/${8 / g}` : ''].filter(x => x !== '').join(' ') + '"';
}

export function fmtArea(m2, units = 'imperial') {
  return units === 'metric' ? `${m2.toFixed(1)} m²` : `${(m2 / (FT * FT)).toFixed(0)} sq ft`;
}

const NUM = String.raw`(\d+(?:\.\d+)?|\.\d+)`;
const FRAC = String.raw`(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)`;

function number(s) {
  s = s.trim();
  if (!s) return 0;
  let m = s.match(new RegExp(`^${FRAC}$`));
  if (m) return +m[3] ? (+m[1] || 0) + +m[2] / +m[3] : NaN;
  m = s.match(new RegExp(`^${NUM}$`));
  return m ? +m[1] : NaN;
}

/**
 * Reads what people actually type: 12'6", 12' 6 1/2", 12ft 6in, 12 6, 150", 3.2m, 320cm, 3200mm.
 * `bare` says what a plain number means: 'ft' | 'in' | 'm' | 'cm'.
 * Returns metres, or null when it can't be read.
 */
export function parseLen(text, bare = 'ft') {
  if (typeof text === 'number') return Number.isFinite(text) ? text * { ft: FT, in: IN, m: 1, cm: 0.01 }[bare] : null;
  let s = String(text ?? '').toLowerCase().replace(/[′’‘`]/g, "'").replace(/[″“”]|''/g, '"').replace(/,/g, '.').trim();
  if (!s) return null;
  let neg = false;
  if (s[0] === '-') { neg = true; s = s.slice(1).trim(); }
  const done = v => (Number.isFinite(v) ? (neg ? -v : v) : null);
  let m = s.match(/^(.+?)\s*(mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|m|met(?:er|re)s?)$/);
  if (m) return done(number(m[1]) * (m[2].startsWith('mm') || m[2].startsWith('milli') ? 0.001 : m[2][0] === 'c' ? 0.01 : 1));
  m = s.match(/^(.+?)\s*(?:'|ft\.?|feet|foot)\s*(.*?)\s*(?:"|in\.?|inch(?:es)?)?$/);
  if (m) return done(number(m[1]) * FT + number(m[2]) * IN);
  m = s.match(/^(.+?)\s*(?:"|in\.?|inch(?:es)?)$/);
  if (m) return done(number(m[1]) * IN);
  if (bare === 'ft' && (m = s.match(/^(\d+)\s+(.+)$/)) && !/^\d+\s*\/\s*\d+$/.test(m[2])) return done(+m[1] * FT + number(m[2]) * IN);
  return done(number(s) * { ft: FT, in: IN, m: 1, cm: 0.01 }[bare]);
}

/** What a plain number should mean in a given kind of box. */
export const bareUnit = (units, big) => (units === 'metric' ? (big ? 'm' : 'cm') : big && units !== 'inches' ? 'ft' : 'in');

export const money = (n, cur = '$') => cur + Math.round(n).toLocaleString('en-US');
