'use client';

import type { CSSProperties } from 'react';

function normKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

// Primary team brand colors (hex without #) for all major leagues.
// Explicit ESPN API hex colors always take precedence when provided.
const TEAM_COLOR_MAP: Record<string, string> = {
  // NBA (30)
  hawks: 'E03A3E',
  celtics: '007A33',
  nets: '5A6270',
  hornets: '00788C',
  bulls: 'CE1141',
  cavaliers: '860038',
  mavericks: '00538C',
  nuggets: '0E2240',
  pistons: 'C8102E',
  warriors: '1D428A',
  rockets: 'CE1141',
  pacers: 'FDBB30',
  clippers: 'C8102E',
  lakers: '552583',
  grizzlies: '5D76A9',
  heat: '98002E',
  bucks: '00471B',
  timberwolves: '236192',
  pelicans: '0C2340',
  knicks: 'F58426',
  thunder: '007AC1',
  magic: '0077C0',
  '76ers': '006BB6',
  sixers: '006BB6',
  suns: 'E56020',
  trailblazers: 'E03A3E',
  blazers: 'E03A3E',
  kings: '5A2D81',
  spurs: '64748B',
  raptors: 'CE1141',
  jazz: '00471B',
  wizards: 'E31837',

  // NFL (32)
  cardinals: '97233F',
  falcons: 'A71930',
  ravens: '5B2CA8',
  bills: '0051BA',
  panthers: '0085CA',
  bears: 'C83803',
  bengals: 'FB4F14',
  browns: 'FF3C00',
  cowboys: '4F7EA8',
  broncos: 'FB4F14',
  lions: '0076B6',
  packers: '205440',
  texans: 'C8102E',
  colts: '004CA3',
  jaguars: '006778',
  chiefs: 'E31837',
  raiders: '94A3B8',
  chargers: '0080C6',
  rams: '003594',
  dolphins: '008E97',
  vikings: '6A3FA8',
  patriots: 'C60C30',
  saints: 'D3BC8D',
  giants: '0B42A3',
  jets: '125740',
  eagles: '004C54',
  steelers: 'FFB612',
  '49ers': 'AA0000',
  seahawks: '69BE28',
  buccaneers: 'D50A0A',
  titans: '4B92DB',
  commanders: '773141',

  // NHL (32)
  ducks: 'F47A38',
  coyotes: '8C2633',
  bruins: 'FFB81C',
  sabres: '003087',
  flames: 'C8102E',
  hurricanes: 'CC0000',
  blackhawks: 'CF0A2C',
  avalanche: '6F263D',
  bluejackets: '002654',
  stars: '006847',
  redwings: 'CE1126',
  oilers: 'FF4C00',
  wild: '154734',
  canadiens: 'AF1E2D',
  predators: 'FFB81C',
  devils: 'CE1126',
  islanders: '00539B',
  rangers: '0038A8',
  senators: 'C52032',
  flyers: 'F74902',
  penguins: 'FCB514',
  sharks: '006D75',
  kraken: '68A2B9',
  blues: '002F87',
  lightning: '0046AD',
  mapleleafs: '003E7E',
  canucks: '00843D',
  goldenknights: 'B4975A',
  capitals: 'C8102E',
  mammoth: '6CACE4',

  // MLB (30)
  diamondbacks: 'A71930',
  braves: 'CE1141',
  orioles: 'DF4601',
  redsox: 'BD3039',
  cubs: '0E3386',
  whitesox: '737D8C',
  reds: 'C6011F',
  guardians: 'E31937',
  rockies: '5C3E8B',
  tigers: 'FA4616',
  astros: 'EB6E1F',
  royals: '004687',
  angels: 'BA0021',
  dodgers: '005A9C',
  marlins: '00A3E0',
  brewers: 'FFC52F',
  twins: 'D31145',
  mets: 'FF5910',
  yankees: '476589',
  athletics: '006341',
  phillies: 'E81828',
  pirates: 'FDB827',
  padres: 'FFC425',
  mariners: '005C5C',
  rays: '8FBCE6',
  bluejays: '134A8E',
  nationals: 'AB0003',
  oriol: 'DF4601',
  sfgiants: 'FD5A1E',
  sanfranciscogiants: 'FD5A1E',
  stlcardinals: 'C41E3A',
  stlouiscard: 'C41E3A',
  texasrangers: '003278',
  arizonacardinals: '97233F',
  floridapanthers: 'C8102E',
  carolinapanthers: '0085CA',
  winnipegjets: '004C97',
  newyorkjets: '125740',
  newyorkrangers: '0038A8',
  sacramentokings: '5A2D81',
  lakings: '64748B',
  losangeleskings: '64748B',

  // EPL & Major European Soccer Clubs
  arsenal: 'EF0107',
  astonvilla: '670E36',
  bournemouth: 'DA291C',
  brentford: 'E30613',
  brighton: '0057B8',
  burnley: '6C1D45',
  chelsea: '034694',
  crystalpalace: '1B458F',
  everton: '003399',
  fulham: '64748B',
  ipswich: '0044A9',
  leeds: '1D428A',
  leicester: '003090',
  liverpool: 'C8102E',
  manchestercity: '6CABDD',
  mancity: '6CABDD',
  manchesterunited: 'DA291C',
  manunited: 'DA291C',
  newcastle: '64748B',
  nottingham: 'DD0000',
  sheffield: 'EE2737',
  southampton: 'D71920',
  sunderland: 'EB172B',
  tottenham: '3B5BA5',
  westham: '7A263A',
  wolverhampton: 'FDB913',
  wolves: 'FDB913',
  barcelona: 'A50044',
  realmadrid: 'D4AF37',
  atleticomadrid: 'CB3524',
  bayernmunich: 'DC052D',
  bayern: 'DC052D',
  borussiadortmund: 'FDE100',
  dortmund: 'FDE100',
  parissaintgermain: '004170',
  psg: '004170',
  intermilan: '010E80',
  internazionale: '010E80',
  acmilan: 'FB090B',
  juventus: '64748B',
  napoli: '12A0D7',
  bayerleverkusen: 'E32221',
  leverkusen: 'E32221',
  benfica: 'E83030',
  porto: '004696',
  sporting: '008057',
  ajax: 'D2122E',
  roma: '8E1F2F',
  lazio: '87D8F7',
  atalanta: '1E71B8',
  rbleipzig: 'DD0741',
  leipzig: 'DD0741',
  monaco: 'E51B23',
  marseille: '2FAEE0',
  lyon: 'DA020E',
  sevilla: 'D00027',
  valencia: 'FF7A00',
  athleticbilbao: 'EE2523',
  villarreal: 'FFE667',
};

// Distinct, visible secondary colors (hex without #) used when two opposing teams share a similar primary color.
const TEAM_SECONDARY_COLOR_MAP: Record<string, string> = {
  // NBA
  hawks: 'C1D32F',
  celtics: 'BA9653',
  nets: '64748B',
  hornets: '1D1160',
  bulls: '64748B',
  cavaliers: 'FFB81C',
  mavericks: '002B5E',
  nuggets: 'FEC524',
  pistons: '1D42BA',
  warriors: 'FFC72C',
  rockets: '64748B',
  pacers: '002D62',
  clippers: '1D428A',
  lakers: 'FDB927',
  grizzlies: '12173F',
  heat: 'F9A01B',
  bucks: 'EEE1C6',
  timberwolves: '78BE20',
  pelicans: 'C8102E',
  knicks: '006BB6',
  thunder: 'EF3B24',
  magic: '64748B',
  '76ers': 'ED174C',
  sixers: 'ED174C',
  suns: '1D1160',
  trailblazers: '64748B',
  blazers: '64748B',
  kings: '63727A',
  spurs: '94A3B8',
  raptors: '753BBD',
  jazz: '002B5C',
  wizards: '1B4F8A',

  // NFL
  cardinals: 'FFB612',
  falcons: '64748B',
  ravens: '9E7C0C',
  bills: 'C60C30',
  panthers: '64748B',
  bears: '1E3A5F',
  bengals: '64748B',
  browns: '7A4A2E',
  cowboys: '94A3B8',
  broncos: '004687',
  lions: 'B0B7BC',
  packers: 'FFB612',
  texans: '1B4F8A',
  colts: '94A3B8',
  jaguars: 'D7A22A',
  chiefs: 'FFB81C',
  raiders: '475569',
  chargers: 'FFC20E',
  rams: 'FFA300',
  dolphins: 'FC4C02',
  vikings: 'FFC62F',
  patriots: '1D4F91',
  saints: '64748B',
  giants: 'A71930',
  jets: '64748B',
  eagles: 'A5ACAF',
  steelers: '64748B',
  '49ers': 'B3995D',
  seahawks: '004687',
  buccaneers: 'FF7900',
  titans: '1B4F8A',
  commanders: 'FFB612',

  // NHL
  ducks: 'B9975B',
  bruins: '64748B',
  sabres: 'FCB514',
  flames: 'F1BE48',
  hurricanes: '64748B',
  blackhawks: 'CF8A2C',
  avalanche: '236192',
  bluejackets: 'CE1126',
  stars: '8F8F8C',
  redwings: '94A3B8',
  oilers: '04407C',
  wild: 'A6192E',
  canadiens: '192168',
  predators: '1B4F8A',
  devils: '64748B',
  islanders: 'F47D30',
  rangers: 'CE1126',
  senators: 'C2912C',
  flyers: '64748B',
  penguins: '64748B',
  sharks: 'EA7200',
  kraken: 'E9072B',
  blues: 'FCB514',
  lightning: '94A3B8',
  mapleleafs: '94A3B8',
  canucks: '0051A5',
  goldenknights: 'C8102E',
  capitals: '1B4F8A',

  // MLB
  diamondbacks: 'A71930',
  braves: '13274F',
  orioles: '64748B',
  redsox: '1D4F91',
  cubs: 'CC3433',
  whitesox: '94A3B8',
  reds: '64748B',
  guardians: '1D4F91',
  rockies: '94A3B8',
  tigers: '1D4F91',
  astros: '1B4F8A',
  royals: 'BD9B60',
  angels: '1B4F8A',
  dodgers: 'EF3E42',
  marlins: 'EF3340',
  brewers: '1D4F91',
  twins: '1D4F91',
  mets: '00468B',
  yankees: '94A3B8',
  athletics: 'EFB21E',
  phillies: '1D4F91',
  pirates: '64748B',
  padres: '7A5230',
  mariners: '1D4F91',
  rays: '8FBCE6',
  bluejays: 'E8291C',
  nationals: '1B4F8A',
  sanfranciscogiants: '64748B',
  sfgiants: '64748B',
  texasrangers: 'C0111F',
  arizonacardinals: 'FFB612',
  floridapanthers: '1D4F91',
  carolinapanthers: '64748B',
  winnipegjets: 'AC162C',
  newyorkjets: '64748B',
  newyorkrangers: 'CE1126',
  sacramentokings: '63727A',
  lakings: '94A3B8',
  losangeleskings: '94A3B8',

  // Soccer
  arsenal: 'D4AF37',
  astonvilla: '95BFE5',
  bournemouth: '64748B',
  brentford: 'FFB81C',
  brighton: 'FFCD00',
  burnley: '6CACE4',
  chelsea: 'DBA111',
  crystalpalace: 'C4122E',
  everton: '94A3B8',
  fulham: 'CC0000',
  ipswich: '94A3B8',
  leeds: 'FFCD00',
  leicester: 'FDBE11',
  liverpool: '00B2A9',
  manchestercity: '1C4E80',
  mancity: '1C4E80',
  manchesterunited: 'FBE122',
  manunited: 'FBE122',
  newcastle: '00B2A9',
  nottingham: '94A3B8',
  sheffield: '64748B',
  southampton: '94A3B8',
  sunderland: '64748B',
  tottenham: '94A3B8',
  westham: '1BB1E7',
  wolverhampton: '64748B',
  wolves: '64748B',
  barcelona: '004D98',
  realmadrid: '5B2CA8',
  atleticomadrid: '1B4F8A',
  bayernmunich: '0066B2',
  bayern: '0066B2',
  borussiadortmund: '64748B',
  dortmund: '64748B',
  parissaintgermain: 'DA291C',
  psg: 'DA291C',
  intermilan: '94A3B8',
  internazionale: '94A3B8',
  acmilan: '64748B',
  juventus: '94A3B8',
  napoli: '94A3B8',
  bayerleverkusen: '64748B',
  leverkusen: '64748B',
  benfica: '94A3B8',
  porto: '94A3B8',
  sporting: '94A3B8',
  ajax: '94A3B8',
  roma: 'F0BC42',
  lazio: '94A3B8',
  atalanta: '94A3B8',
  rbleipzig: '1D4F91',
  leipzig: '1D4F91',
  monaco: 'D4AF37',
  marseille: '94A3B8',
  lyon: '1D4F91',
  sevilla: '94A3B8',
  valencia: '1D4F91',
  athleticbilbao: '64748B',
  villarreal: '005187',
};

function sanitizeHex(raw?: string): string | null {
  if (!raw) return null;
  const clean = raw.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return clean.toUpperCase();
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function getLuminance(hex: string): number {
  const [r, g, b] = hexToRgbTuple(hex).map(v => v / 255);
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function rgbToHslTuple(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgbTuple(hex).map(v => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
    case g: h = ((b - r) / d + 2) / 6; break;
    case b: h = ((r - g) / d + 4) / 6; break;
  }
  return [h * 360, s, l];
}

function getColorDistance(hexA: string, hexB: string): number {
  const [r1, g1, b1] = hexToRgbTuple(hexA);
  const [r2, g2, b2] = hexToRgbTuple(hexB);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

function areColorsTooSimilar(hexA: string, hexB: string): boolean {
  const [h1, s1] = rgbToHslTuple(hexA);
  const [h2, s2] = rgbToHslTuple(hexB);
  if (s1 >= 0.2 && s2 >= 0.2) {
    const hueDiff = Math.min(Math.abs(h1 - h2), 360 - Math.abs(h1 - h2));
    if (hueDiff < 42) return true;
  }
  return getColorDistance(hexA, hexB) < 95;
}

function lookupColorInMap(teamName: string, map: Record<string, string>): string | null {
  const key = normKey(teamName);
  if (!key) return null;
  let bestKey = '';
  for (const mapKey of Object.keys(map)) {
    if (key === mapKey) {
      bestKey = mapKey;
      break;
    }
    if (key.includes(mapKey) && mapKey.length > bestKey.length) {
      bestKey = mapKey;
    }
  }
  return bestKey ? `#${map[bestKey]}` : null;
}

/**
 * Resolves a team's brand color (hex with #) using ESPN hex first, then our multi-sport map.
 * Lifts near-black/near-white colors to visible tones so dark-mode gradients always read cleanly.
 */
export function getTeamBrandColor(teamName: string, espnHex?: string): string {
  const explicit = sanitizeHex(espnHex);
  if (explicit) {
    const lum = getLuminance(explicit);
    if (lum > 0.015 && lum < 0.88) return `#${explicit}`;
  }

  const mapped = lookupColorInMap(teamName, TEAM_COLOR_MAP);
  if (mapped) return mapped;

  return explicit ? `#${explicit}` : '#475569';
}

function getTeamSecondaryColor(teamName: string, espnAltHex?: string): string | null {
  const explicit = sanitizeHex(espnAltHex);
  if (explicit) {
    const lum = getLuminance(explicit);
    if (lum > 0.02 && lum < 0.82) return `#${explicit}`;
  }
  return lookupColorInMap(teamName, TEAM_SECONDARY_COLOR_MAP);
}

/**
 * Resolves opposing team colors for matchup/score gradients.
 * If both teams share a similar color (e.g. red vs red like Wizards vs Raptors),
 * automatically switches one team to a distinct secondary color.
 */
export function resolveMatchupTeamColors(
  awayName: string,
  homeName: string,
  awayEspnHex?: string,
  homeEspnHex?: string,
  awayAltHex?: string,
  homeAltHex?: string
): { awayHex: string; homeHex: string } {
  const awayPrimary = getTeamBrandColor(awayName, awayEspnHex);
  const homePrimary = getTeamBrandColor(homeName, homeEspnHex);

  if (!areColorsTooSimilar(awayPrimary, homePrimary)) {
    return { awayHex: awayPrimary, homeHex: homePrimary };
  }

  const awaySecondary = getTeamSecondaryColor(awayName, awayAltHex);
  const homeSecondary = getTeamSecondaryColor(homeName, homeAltHex);

  if (awaySecondary && !areColorsTooSimilar(awaySecondary, homePrimary)) {
    return { awayHex: awaySecondary, homeHex: homePrimary };
  }
  if (homeSecondary && !areColorsTooSimilar(awayPrimary, homeSecondary)) {
    return { awayHex: awayPrimary, homeHex: homeSecondary };
  }
  if (awaySecondary && homeSecondary && !areColorsTooSimilar(awaySecondary, homeSecondary)) {
    return { awayHex: awaySecondary, homeHex: homeSecondary };
  }

  // Final fallback: pair the best available secondary or neutral slate so sides always contrast clearly
  const fallbackAway =
    awaySecondary && getColorDistance(awaySecondary, homePrimary) > getColorDistance(awayPrimary, homePrimary)
      ? awaySecondary
      : '#64748B';
  return { awayHex: fallbackAway, homeHex: homePrimary };
}

export function hexAlpha(hex: string, alpha: number): string {
  const clean = sanitizeHex(hex) || '475569';
  const [r, g, b] = hexToRgbTuple(clean);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Brightens very dark brand colors slightly for crisp readable labels on dark backgrounds.
 */
export function getReadableTeamAccent(hex: string): string {
  const clean = sanitizeHex(hex) || '94A3B8';
  const lum = getLuminance(clean);
  if (lum >= 0.16) return `#${clean}`;
  const [r, g, b] = hexToRgbTuple(clean);
  const boost = lum < 0.04 ? 0.55 : 0.36;
  const nr = Math.min(255, Math.round(r + (255 - r) * boost));
  const ng = Math.min(255, Math.round(g + (255 - g) * boost));
  const nb = Math.min(255, Math.round(b + (255 - b) * boost));
  return `rgb(${nr}, ${ng}, ${nb})`;
}

/**
 * Builds the dual-team ambient gradient background + soft colored border for matchup/score hero cards.
 */
export function buildDualTeamGradientStyle(awayHex: string, homeHex: string): CSSProperties {
  return {
    backgroundImage: [
      `radial-gradient(ellipse 68% 125% at 0% 50%, ${hexAlpha(awayHex, 0.34)} 0%, ${hexAlpha(awayHex, 0.12)} 42%, transparent 74%)`,
      `radial-gradient(ellipse 68% 125% at 100% 50%, ${hexAlpha(homeHex, 0.34)} 0%, ${hexAlpha(homeHex, 0.12)} 42%, transparent 74%)`,
      'linear-gradient(180deg, rgba(17, 23, 30, 0.96) 0%, rgba(11, 15, 21, 0.98) 100%)',
    ].join(', '),
    borderColor: 'rgba(255, 255, 255, 0.10)',
    boxShadow: `inset 1px 0 28px -18px ${hexAlpha(awayHex, 0.65)}, inset -1px 0 28px -18px ${hexAlpha(homeHex, 0.65)}`,
  };
}
