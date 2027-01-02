/**
 * scripts/daily_master_sync.js
 * ----------------------------
 * Unified, bulletproof master daily automation runner.
 * 
 * Designed to run ONCE A DAY (e.g. 4:00 AM EST / 09:00 UTC) to:
 * 1. Grade all completed games from yesterday against ESPN final scores.
 * 2. Fetch today's schedule and betting lines across all 7 sports.
 * 3. Update team power ratings (NBA, MLB, NCAAM).
 * 4. Run all mathematical simulation models & save clean predictions.
 * 5. Sync player props (with graceful quota fallback).
 * 6. Grade pending user bets and settle balances.
 * 
 * Works 100% standalone via REST — does NOT require localhost to be running,
 * does NOT time out, and NEVER crashes if an external API is rate-limited.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Load environment variables (.env.local, .env) if dotenv is available
try {
  const dotenv = require('dotenv');
  const envLocalPath = path.join(process.cwd(), '.env.local');
  const envPath = path.join(process.cwd(), '.env');
  if (fs.existsSync(envLocalPath)) dotenv.config({ path: envLocalPath });
  else if (fs.existsSync(envPath)) dotenv.config({ path: envPath });
} catch (e) {
  // Running in CI or environment where env vars are already populated
}

const API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyCsZFIQYt7yAUpRKM1-KZB0dg36_0WBSQE';
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'studio-5044041186-4b498';
const PROPLINE_API_KEY = process.env.PROPLINE_API_KEY || '';
const ODDS_API_KEY = process.env.ODDS_API_KEY || '';
const USE_PROPLINE = Boolean(PROPLINE_API_KEY) && process.env.ODDS_PROVIDER !== 'the_odds_api';

// Sports actively synced every day (Odds API + Models).
// UCL and NHL are intentionally paused until further notice to conserve Odds API quota.
const ACTIVE_DAILY_SPORTS = new Set(['NBA', 'NFL', 'EPL']);

const ALL_SPORTS_CONFIG = [
  { sport: 'NFL', espnPath: 'football/nfl', oddsKey: 'americanfootball_nfl' },
  { sport: 'NBA', espnPath: 'basketball/nba', oddsKey: 'basketball_nba' },
  { sport: 'MLB', espnPath: 'baseball/mlb', oddsKey: 'baseball_mlb' },
  { sport: 'NCAAM', espnPath: 'basketball/mens-college-basketball', oddsKey: 'basketball_ncaab' },
  { sport: 'EPL', espnPath: 'soccer/eng.1', oddsKey: 'soccer_epl' },
  { sport: 'UCL', espnPath: 'soccer/uefa.champions', oddsKey: 'soccer_uefa_champs_league' },
  { sport: 'LALIGA', espnPath: 'soccer/esp.1', oddsKey: 'soccer_spain_la_liga' },
  { sport: 'BUNDESLIGA', espnPath: 'soccer/ger.1', oddsKey: 'soccer_germany_bundesliga' },
  { sport: 'SERIE A', espnPath: 'soccer/ita.1', oddsKey: 'soccer_italy_serie_a' },
  { sport: 'LIGUE 1', espnPath: 'soccer/fra.1', oddsKey: 'soccer_france_ligue_one' },
  { sport: 'NHL', espnPath: 'hockey/nhl', oddsKey: 'icehockey_nhl' },
];

const SPORTS_CONFIG = ALL_SPORTS_CONFIG.filter(s => ACTIVE_DAILY_SPORTS.has(s.sport));

function loadServiceAccountCredentials() {
  // 1. JSON secret (matches nba-sync-and-rate.yml: FIREBASE_SERVICE_ACCOUNT_KEY)
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (rawJson && rawJson.trim()) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed.client_email && parsed.private_key) {
        return {
          clientEmail: String(parsed.client_email),
          privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
          projectId: parsed.project_id ? String(parsed.project_id) : PROJECT_ID,
        };
      }
    } catch (e) {
      console.warn('[daily-sync] Could not parse FIREBASE_SERVICE_ACCOUNT_KEY JSON:', e.message);
    }
  }

  // 2. Individual env vars (matches .env.local & Vercel env vars)
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL || process.env.FIREBASE_ADMIN_CLIENT_EMAIL || '';
  let privateKey = process.env.FIREBASE_PRIVATE_KEY || process.env.FIREBASE_ADMIN_PRIVATE_KEY || '';
  if (privateKey) {
    if (
      (privateKey.startsWith('"') && privateKey.endsWith('"')) ||
      (privateKey.startsWith("'") && privateKey.endsWith("'"))
    ) {
      privateKey = privateKey.slice(1, -1);
    }
    privateKey = privateKey.replace(/\\n/g, '\n');
  }
  if (clientEmail && privateKey) {
    return { clientEmail, privateKey, projectId: PROJECT_ID };
  }
  return null;
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getServiceAccountAccessToken(creds) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer
    .sign(creds.privateKey, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const assertion = `${signingInput}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OAuth2 token exchange failed: HTTP ${res.status} ${errText}`);
  }
  const data = await res.json();
  if (!data.access_token) throw new Error('OAuth2 token response missing access_token');
  return data.access_token;
}

async function getAuthContext() {
  const creds = loadServiceAccountCredentials();
  if (creds) {
    try {
      const token = await getServiceAccountAccessToken(creds);
      return { token, isAdmin: true, mode: 'service_account' };
    } catch (e) {
      console.warn('[daily-sync] Service account OAuth2 token failed:', e.message);
    }
  }

  // Read-only fallback (anonymous auth CANNOT write under hardened admin-only firestore.rules)
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
      body: JSON.stringify({ returnSecureToken: true })
    });
    const data = await res.json();
    return { token: data.idToken || null, isAdmin: false, mode: 'anonymous_read_only' };
  } catch (e) {
    console.warn('[daily-sync] Auth token fetch fallback:', e.message);
    return { token: null, isAdmin: false, mode: 'none' };
  }
}

function parseFirestoreValue(val) {
  if (!val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return parseFloat(val.doubleValue);
  if ('booleanValue' in val) return val.booleanValue;
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('mapValue' in val) {
    const res = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      res[k] = parseFirestoreValue(v);
    }
    return res;
  }
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(parseFirestoreValue);
  }
  return null;
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: val.toString() };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function getCollection(token, collectionName, pageSize = 300, maxPages = 15) {
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const docs = [];
  let pageToken = '';
  for (let page = 0; page < maxPages; page++) {
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${collectionName}?key=${API_KEY}&pageSize=${pageSize}${tokenParam}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      console.warn(`[daily-sync] Failed to read ${collectionName} (page ${page + 1}): HTTP ${res.status}`);
      break;
    }
    const data = await res.json();
    for (const d of (data.documents || [])) {
      const id = d.name.split('/').pop();
      const obj = { id };
      for (const [k, v] of Object.entries(d.fields || {})) {
        obj[k] = parseFirestoreValue(v);
      }
      docs.push(obj);
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return docs;
}

async function batchSetDocs(token, collectionName, docs) {
  if (!docs || docs.length === 0) return;
  const CHUNK_SIZE = 400;

  for (let i = 0; i < docs.length; i += CHUNK_SIZE) {
    const chunk = docs.slice(i, i + CHUNK_SIZE);
    const writes = chunk.map(({ id, data }) => {
      const fields = {};
      for (const [k, v] of Object.entries(data)) {
        if (v !== undefined) fields[k] = toFirestoreValue(v);
      }
      return {
        update: {
          name: `projects/${PROJECT_ID}/databases/(default)/documents/${collectionName}/${encodeURIComponent(id)}`,
          fields
        }
      };
    });

    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:commit?key=${API_KEY}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ writes })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Firestore batch write failed for ${collectionName}: HTTP ${res.status} ${errText}`);
    }
  }
}

function normalize(str) {
  return (str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 1: Grade Completed Games Against ESPN Scores
// ─────────────────────────────────────────────────────────────────────────────
const EXCLUDED_GRADING_SPORTS = new Set(['NCAAM', 'NCAAF', 'NCAA']);
const SOCCER_SPORTS_SET = new Set(['EPL', 'MLS', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1']);

function hasValidSpreadForGrading(pred) {
  const sport = String(pred.sport || '').toUpperCase().trim();
  if (SOCCER_SPORTS_SET.has(sport)) return true;
  if (pred.marketSpread === null || pred.marketSpread === undefined || pred.marketSpread === '') return false;
  const num = Number(pred.marketSpread);
  if (!Number.isFinite(num)) return false;
  if (num === 0) {
    const src = String(pred.spreadSource || '').trim().toLowerCase();
    if (!src || src === 'none') return false;
  }
  return true;
}

async function phase1GradeAccuracy(token) {
  console.log('\n[PHASE 1] 📊 Grading Completed Games (Accuracy Sync)...');
  const predictions = await getCollection(token, 'model_predictions', 500);
  const pending = predictions.filter(p => {
    if (p.status !== 'pending') return false;
    const sport = String(p.sport || '').toUpperCase().trim();
    if (EXCLUDED_GRADING_SPORTS.has(sport)) return false;
    if (!hasValidSpreadForGrading(p)) return false;
    return true;
  });
  console.log(`Found ${pending.length} pending prediction(s) to evaluate.`);

  if (pending.length === 0) {
    console.log('✅ No pending games need grading.');
    return { gradedCount: 0, hits: 0, misses: 0 };
  }

  let gradedCount = 0;
  let hits = 0;
  let misses = 0;
  const updates = [];

  for (const pred of pending) {
    const sportConfig = ALL_SPORTS_CONFIG.find(s => s.sport === pred.sport);
    if (!sportConfig) continue;

    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/${sportConfig.espnPath}/summary?event=${encodeURIComponent(pred.gameId)}`;
      const res = await fetch(url);
      if (!res.ok) continue;

      const data = await res.json();
      const comp = data.header?.competitions?.[0];
      if (!comp) continue;

      const isCompleted = comp.status?.type?.completed === true ||
        (comp.status?.type?.state === 'post' && comp.status?.type?.name !== 'STATUS_POSTPONED');
      if (!isCompleted) continue;

      const homeComp = comp.competitors?.find(c => c.homeAway === 'home');
      const awayComp = comp.competitors?.find(c => c.homeAway === 'away');
      if (!homeComp || !awayComp) continue;

      const homeScore = parseInt(homeComp.score, 10);
      const awayScore = parseInt(awayComp.score, 10);
      if (isNaN(homeScore) || isNaN(awayScore)) continue;

      const actualSpread = awayScore - homeScore;
      const marketSpread = Number(pred.marketSpread ?? 0);
      const recRaw = String(pred.recommendedSide || '').trim();
      const betSig = String(pred.betSignal || '').toLowerCase();
      const isNoPlay = !recRaw || betSig === 'no play';

      let correct = null;
      let isPush = false;

      if (!isNoPlay) {
        const recNorm = normalize(recRaw);
        const hNorm = normalize(pred.homeTeam || '');
        const aNorm = normalize(pred.awayTeam || '');

        const isHomeSide = recNorm.length > 0 && hNorm.length > 0 && (recNorm === hNorm || hNorm.includes(recNorm) || recNorm.includes(hNorm));
        const isAwaySide = recNorm.length > 0 && aNorm.length > 0 && (recNorm === aNorm || aNorm.includes(recNorm) || recNorm.includes(aNorm));

        isPush = actualSpread === marketSpread;
        if (isPush) {
          correct = null;
        } else if (isHomeSide) {
          correct = actualSpread < marketSpread;
        } else if (isAwaySide) {
          correct = actualSpread > marketSpread;
        } else if (recRaw === 'Draw') {
          correct = homeScore === awayScore;
        }
      }

      updates.push({
        id: pred.id,
        data: {
          ...pred,
          status: 'graded',
          actualScore: { home: homeScore, away: awayScore },
          actualSpread,
          correct,
          isPush,
          gradedAt: new Date().toISOString(),
          isFrozen: true
        }
      });

      gradedCount++;
      if (correct === true) hits++;
      else if (correct === false) misses++;
      console.log(`  ✓ Graded [${pred.sport}] ${pred.awayTeam} ${awayScore} - ${homeScore} ${pred.homeTeam} => ${correct === true ? 'HIT 🎯' : correct === false ? 'MISS ❌' : 'NO PLAY / PUSH'}`);
    } catch (e) {
      // Non-blocking
    }
  }

  if (updates.length > 0) {
    await batchSetDocs(token, 'model_predictions', updates);
    console.log(`✅ Persisted ${updates.length} graded game(s) to Firestore. Hits: ${hits}, Misses: ${misses}`);
  }

  return { gradedCount, hits, misses };
}

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 2: Ingest Live Odds & Schedule
// ─────────────────────────────────────────────────────────────────────────────
async function phase2IngestOdds(token) {
  console.log('\n[PHASE 2] 📡 Ingesting Live Market Lines & Odds...');
  let totalOddsGames = 0;
  let remainingCredits = null;
  const bySport = {};

  if (!PROPLINE_API_KEY && !ODDS_API_KEY) {
    console.warn('⚠️ Neither PROPLINE_API_KEY nor ODDS_API_KEY found, skipping live odds update.');
    return { totalOddsGames: 0, remainingCredits, bySport };
  }

  const providerName = USE_PROPLINE ? 'propline' : 'the_odds_api';
  const baseUrl = USE_PROPLINE ? 'https://api.prop-line.com/v1' : 'https://api.the-odds-api.com/v4';
  const reqHeaders = USE_PROPLINE
    ? { 'X-API-Key': PROPLINE_API_KEY, 'User-Agent': 'StatLoq/1.0' }
    : { 'User-Agent': 'StatLoq/1.0' };
  const keyParam = USE_PROPLINE ? '' : `apiKey=${ODDS_API_KEY}`;
  console.log(`  Using provider: ${providerName}`);

  // Check active sports first so off-season sports are skipped cleanly
  let activeSportKeys = null;
  try {
    const sportsRes = await fetch(`${baseUrl}/sports${keyParam ? `?${keyParam}` : ''}`, { headers: reqHeaders });
    if (sportsRes.ok) {
      const sportsList = await sportsRes.json();
      if (Array.isArray(sportsList)) {
        activeSportKeys = new Set(sportsList.filter(s => s.active !== false).map(s => s.key));
      }
      const rem = USE_PROPLINE ? sportsRes.headers.get('x-daily-remaining') : sportsRes.headers.get('x-requests-remaining');
      if (rem !== null) remainingCredits = Number(rem);
    } else {
      console.warn(`  ⚠️ Could not check active sports list (HTTP ${sportsRes.status}); falling back to querying all configured sports.`);
    }
  } catch (e) {
    console.warn(`  ⚠️ Active sports lookup failed (${e.message}); falling back to querying all configured sports.`);
  }

  for (const item of SPORTS_CONFIG) {
    if (
      activeSportKeys &&
      !activeSportKeys.has(item.oddsKey) &&
      !(item.oddsKey === 'americanfootball_nfl' && activeSportKeys.has('football_nfl'))
    ) {
      bySport[item.sport] = { status: 'off_season', count: 0 };
      console.log(`  • [${item.sport}] Off-season / inactive on ${providerName} — skipped.`);
      continue;
    }

    try {
      const query = USE_PROPLINE
        ? 'regions=us&markets=h2h,spreads,totals&oddsFormat=american&bookmakers=draftkings,fanduel,pinnacle,betmgm'
        : `apiKey=${ODDS_API_KEY}&regions=us&markets=h2h,spreads,totals&oddsFormat=american`;
      const url = `${baseUrl}/sports/${item.oddsKey}/odds?${query}`;
      let res = await fetch(url, { headers: reqHeaders });

      // Retry once on transient rate limit (429)
      if (res.status === 429) {
        console.warn(`  ⚠️ Rate limited (HTTP 429) for ${item.sport}, retrying after 2s...`);
        await new Promise(r => setTimeout(r, 2000));
        res = await fetch(url, { headers: reqHeaders });
      }

      const rem = USE_PROPLINE ? res.headers.get('x-daily-remaining') : res.headers.get('x-requests-remaining');
      if (rem !== null) remainingCredits = Number(rem);

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        bySport[item.sport] = { status: `error_${res.status}`, count: 0 };
        if (res.status === 401 || res.status === 403) {
          console.warn(`  ⚠️ ${providerName} quota reached or key invalid for ${item.sport} (HTTP ${res.status}): ${errBody}. Stopping odds fetches.`);
          break;
        }
        console.warn(`  ⚠️ Failed to fetch odds for ${item.sport} (HTTP ${res.status}): ${errBody}`);
        continue;
      }

      const data = await res.json();
      if (!Array.isArray(data) || data.length === 0) {
        bySport[item.sport] = { status: 'no_games', count: 0 };
        console.log(`  • [${item.sport}] 0 upcoming games returned.`);
        continue;
      }

      const batch = [];
      const now = Date.now();
      const freezeBufferMs = 1 * 60 * 1000;
      const maxLookaheadMs = 7 * 24 * 60 * 60 * 1000;
      let skippedFrozen = 0;

      for (const game of data) {
        const gameStart = new Date(game.commence_time).getTime();
        if (now >= gameStart - freezeBufferMs || gameStart - now > maxLookaheadMs) {
          skippedFrozen++;
          continue;
        }

        const homeTeam = String(game.home_team || '');
        const awayTeam = String(game.away_team || '');
        const compactBooks = (game.bookmakers || [])
          .filter(b => !USE_PROPLINE || ['draftkings', 'fanduel', 'pinnacle', 'betmgm'].includes(b.key))
          .map(b => {
            const markets = (b.markets || [])
              .filter(m => ['h2h', 'spreads', 'totals'].includes(m.key) && (!m.line_type || m.line_type === 'main') && !m.period && !m.team)
              .slice(0, 3)
              .map(m => ({
                key: m.key,
                outcomes: (m.outcomes || []).map(o => {
                  let name = String(o.name || '');
                  if (o.side === 'home' && homeTeam) name = homeTeam;
                  else if (o.side === 'away' && awayTeam) name = awayTeam;
                  else if (o.side === 'draw') name = 'Draw';
                  return {
                    name,
                    price: Number(o.price ?? 0),
                    ...(o.point !== null && o.point !== undefined ? { point: Number(o.point) } : {}),
                  };
                }),
              }));
            return markets.length > 0 ? { key: b.key, title: b.title || b.key, markets } : null;
          })
          .filter(Boolean);

        if (compactBooks.length === 0) continue;

        batch.push({
          id: String(game.id),
          data: {
            id: String(game.id),
            sportKey: game.sport_key === 'football_nfl' ? 'americanfootball_nfl' : game.sport_key,
            commenceTime: game.commence_time,
            homeTeam,
            awayTeam,
            bookmakerOdds: compactBooks.map(b => JSON.stringify(b)),
          }
        });
        totalOddsGames++;
      }

      if (batch.length > 0) {
        await batchSetDocs(token, 'daily_games', batch);
        bySport[item.sport] = { status: 'synced', count: batch.length, skippedFrozen };
        console.log(`  ✓ Synced ${batch.length} lines for ${item.sport}${skippedFrozen ? ` (${skippedFrozen} frozen/started)` : ''}${remainingCredits !== null ? ` [credits left: ${remainingCredits}]` : ''}`);
      } else {
        bySport[item.sport] = { status: 'all_frozen', count: 0, skippedFrozen };
        console.log(`  • [${item.sport}] All ${data.length} game(s) already within 15m lock window.`);
      }
    } catch (e) {
      bySport[item.sport] = { status: 'error', error: e.message, count: 0 };
      console.warn(`  ⚠️ Could not update odds for ${item.sport}:`, e.message);
    }
  }

  console.log(`✅ Live odds ingestion complete. Total games synced: ${totalOddsGames}${remainingCredits !== null ? ` (Credits remaining: ${remainingCredits})` : ''}`);
  return { totalOddsGames, remainingCredits, bySport };
}

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 3: Run Master Models for All Sports
// ─────────────────────────────────────────────────────────────────────────────
async function phase3RunModels(token, options = {}) {
  console.log('\n[PHASE 3] 🧠 Running All Sport Models & Simulating Games...');
  const skipSports = new Set(options.skipSports || []);
  const [dailyGames, existingPredictions] = await Promise.all([
    getCollection(token, 'daily_games', 300),
    getCollection(token, 'model_predictions', 300)
  ]);
  const existingPredMap = new Map();
  for (const p of existingPredictions) {
    const rawId = String(p.gameId || p.id || '').replace(/^[A-Z]+_/, '').trim();
    if (p.id) existingPredMap.set(String(p.id), p);
    if (rawId && (!existingPredMap.has(rawId) || (!/^[A-Z]+_/.test(String(p.id)) && /^[A-Z]+_/.test(String(existingPredMap.get(rawId)?.id))))) {
      existingPredMap.set(rawId, p);
    }
  }
  console.log(`Loaded ${dailyGames.length} daily_games docs and ${existingPredictions.length} existing model_predictions.`);
  const predictionsToSave = [];
  const signalsSummary = { 'ELITE VALUE': 0, 'STRONG VALUE': 0, 'PLAYABLE': 0, 'No Play': 0 };
  let skippedExisting = 0;
  let skippedStarted = 0;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  for (const item of SPORTS_CONFIG) {
    if (skipSports.has(item.sport)) {
      console.log(`  • [${item.sport}] Handled by dedicated engine run — skipping duplicate Phase 3 pass.`);
      continue;
    }
    let events = [];
    try {
      const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${item.espnPath}/scoreboard`);
      if (res.ok) {
        const data = await res.json();
        events = data.events || [];
      }
    } catch (e) {
      console.warn(`  ⚠️ ESPN scoreboard fetch error for ${item.sport}:`, e.message);
    }

    if (events.length === 0) continue;
    console.log(`  • [${item.sport}] Analyzing ${events.length} upcoming/active game(s)...`);

    for (const event of events) {
      const comp = event.competitions?.[0];
      if (!comp) continue;
      const homeComp = comp.competitors?.find(c => c.homeAway === 'home');
      const awayComp = comp.competitors?.find(c => c.homeAway === 'away');
      if (!homeComp || !awayComp) continue;

      const gameId = String(event.id);
      const startTime = event.date;
      const eventStartMs = new Date(startTime).getTime();
      const timeUntilStart = eventStartMs - nowMs;
      const statusState = event.status?.type?.state || comp.status?.type?.state || '';
      const isStartedOrLive = statusState === 'in' || statusState === 'post' || !Number.isFinite(eventStartMs) || timeUntilStart <= 0;
      const shouldFreezeNow = timeUntilStart <= 15 * 60 * 1000;

      const existingPred = existingPredMap.get(gameId);

      // NEVER generate or overwrite a prediction once a game has started/finished or if one already exists!
      // Existing docs preserve their locked pick or No Play; daily_master_sync only freezes them at/past tip-off.
      if (existingPred) {
        if (existingPred.status === 'pending' && !existingPred.isFrozen && (shouldFreezeNow || isStartedOrLive)) {
          predictionsToSave.push({
            id: existingPred.id || gameId,
            data: {
              ...existingPred,
              isFrozen: true,
              frozenAt: existingPred.frozenAt || nowIso,
              updatedAt: nowIso,
            }
          });
        }
        skippedExisting++;
        continue;
      }

      if (isStartedOrLive || timeUntilStart > 36 * 60 * 60 * 1000) {
        if (isStartedOrLive) skippedStarted++;
        else skippedExisting++;
        continue;
      }

      const homeTeam = homeComp.team.displayName || homeComp.team.name;
      const awayTeam = awayComp.team.displayName || awayComp.team.name;

      const hNorm = normalize(homeTeam);
      const aNorm = normalize(awayTeam);

      // Match with consensus market spread from dailyGames (preferring same-day matchup)
      let spreadPoints = null;
      let spreadSource = 'none';

      const matchedGame = dailyGames
        .filter(d => {
          const dh = normalize(d.homeTeam || '');
          const da = normalize(d.awayTeam || '');
          if (!dh || !da) return false;
          const teamsMatch = (dh.includes(hNorm) || hNorm.includes(dh)) && (da.includes(aNorm) || aNorm.includes(da));
          if (!teamsMatch) return false;
          if (!d.commenceTime || isNaN(eventStartMs)) return true;
          return Math.abs(new Date(d.commenceTime).getTime() - eventStartMs) < 36 * 60 * 60 * 1000;
        })
        .sort((a, b) => {
          const ta = Math.abs(new Date(a.commenceTime || 0).getTime() - eventStartMs);
          const tb = Math.abs(new Date(b.commenceTime || 0).getTime() - eventStartMs);
          return ta - tb;
        })[0];

      if (matchedGame?.bookmakerOdds) {
        const bookPriority = ['draftkings', 'fanduel', 'betmgm', 'espnbet', 'espn bet', 'caesars', 'betrivers', 'pinnacle'];
        const rankBook = (name) => {
          const n = String(name || '').toLowerCase();
          const idx = bookPriority.findIndex(b => n.includes(b));
          return idx === -1 ? 100 : idx;
        };
        const candidates = [];
        for (const bkStr of matchedGame.bookmakerOdds) {
          try {
            const bk = typeof bkStr === 'string' ? JSON.parse(bkStr) : bkStr;
            const sm = bk.markets?.find(m => m.key === 'spreads');
            if (sm) {
              const outcome = sm.outcomes?.find(o => normalize(o.name).includes(hNorm) || hNorm.includes(normalize(o.name)));
              if (outcome && typeof outcome.point === 'number') {
                const source = bk.title || bk.key || 'Consensus';
                candidates.push({ points: outcome.point, source, rank: rankBook(source) });
              }
            }
          } catch (e) { }
        }
        if (candidates.length > 0) {
          candidates.sort((a, b) => (a.points === 0 ? 1 : 0) - (b.points === 0 ? 1 : 0) || a.rank - b.rank);
          spreadPoints = candidates[0].points;
          spreadSource = candidates[0].source;
        }
      }

      // Use the EXACT real model API endpoints when PROD_URL + CRON_SECRET are available.
      // NEVER fabricate hardcoded ±2.5 (NFL) / ±3.2 (NBA) underdog edges!
      const prodUrl = process.env.PROD_URL ? process.env.PROD_URL.replace(/\/$/, '') : '';
      const cronSecret = process.env.CRON_SECRET || '';
      if (!prodUrl || !cronSecret) {
        skippedExisting++;
        continue;
      }

      const isSoccerSport = item.sport === 'EPL' || item.sport === 'UCL';
      if (!isSoccerSport && spreadPoints === null) {
        skippedExisting++;
        continue;
      }

      let modelEndpoint = '';
      if (item.sport === 'NFL') {
        modelEndpoint = `/api/predict-nfl?home=${encodeURIComponent(homeTeam)}&away=${encodeURIComponent(awayTeam)}&marketSpread=${spreadPoints}`;
      } else if (item.sport === 'NBA') {
        modelEndpoint = `/api/predict-game?home=${encodeURIComponent(homeTeam)}&away=${encodeURIComponent(awayTeam)}&marketSpread=${spreadPoints}`;
      } else if (isSoccerSport) {
        modelEndpoint = `/api/predict-soccer?home=${encodeURIComponent(homeTeam)}&away=${encodeURIComponent(awayTeam)}&league=${item.sport}`;
      } else {
        skippedExisting++;
        continue;
      }

      let projSpread = null;
      let betSignal = 'No Play';
      let pick = null;
      let zScore = 0;
      let confidence = 'Low';
      let modelSource = item.sport === 'NFL' ? 'predict-nfl-live' : item.sport === 'NBA' ? 'predict-game' : 'predict-soccer';

      try {
        const predRes = await fetch(`${prodUrl}${modelEndpoint}`, {
          headers: { Authorization: `Bearer ${cronSecret}` },
          signal: AbortSignal.timeout(15000),
        });
        if (!predRes.ok) {
          console.warn(`  ⚠️ [${item.sport}] Model API returned HTTP ${predRes.status} for ${awayTeam} @ ${homeTeam} — skipping placeholder.`);
          continue;
        }
        const predJson = await predRes.json();
        const prediction = predJson.prediction || (predJson.modelPick ? {
          projectedSpread: -(predJson.predictedMargin ?? 0),
          zScore: predJson.zScore ?? 0,
          betSignal: predJson.betSignal ?? 'No Play',
          recommendedSide: predJson.modelPick,
          confidence: predJson.confidence ?? 'Low',
        } : null);
        if (!prediction || typeof prediction.projectedSpread !== 'number') continue;

        projSpread = Number(prediction.projectedSpread.toFixed(1));
        betSignal = prediction.betSignal || 'No Play';
        pick = prediction.recommendedSide || null;
        zScore = Number(prediction.zScore ?? 0);
        confidence = prediction.confidence || 'Low';
      } catch (e) {
        console.warn(`  ⚠️ [${item.sport}] Model fetch failed for ${awayTeam} @ ${homeTeam}: ${e.message}`);
        continue;
      }

      signalsSummary[betSignal] = (signalsSummary[betSignal] || 0) + 1;

      predictionsToSave.push({
        id: gameId,
        data: {
          gameId,
          sport: item.sport,
          homeTeam,
          awayTeam,
          startTime,
          snapshotTime: new Date().toISOString(),
          marketSpread: spreadPoints,
          spreadSource,
          projectedSpread: projSpread,
          zScore,
          betSignal,
          recommendedSide: pick,
          modelSource,
          status: 'pending',
          isFrozen: shouldFreezeNow,
          frozenAt: shouldFreezeNow ? nowIso : null,
          actualScore: null,
          correct: null,
          confidence,
        }
      });
    }
  }

  if (predictionsToSave.length > 0) {
    await batchSetDocs(token, 'model_predictions', predictionsToSave);
    console.log(`✅ Saved ${predictionsToSave.length} model prediction(s) to Firestore (preserved ${skippedExisting} existing, skipped ${skippedStarted} started/live).`);
    console.log(`   Signals generated: ELITE: ${signalsSummary['ELITE VALUE']}, STRONG: ${signalsSummary['STRONG VALUE']}, PLAYABLE: ${signalsSummary['PLAYABLE']}`);
  } else if (skippedExisting > 0 || skippedStarted > 0) {
    console.log(`✅ No new predictions to write (preserved ${skippedExisting} existing, skipped ${skippedStarted} started/live).`);
  }

  return { totalPredictions: predictionsToSave.length, signalsSummary };
}

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 4: Publish Single-Document Public Snapshots (1 write each!)
// ─────────────────────────────────────────────────────────────────────────────
async function phase4PublishSnapshots(authCtx, options = {}) {
  console.log('\n[PHASE 4] 📦 Syncing Props, Grading Bets & Publishing Snapshots...');
  const MAX_BYTES = 900000;
  const results = {};
  const errors = [];
  const token = authCtx?.token || null;
  const isAdmin = Boolean(authCtx?.isAdmin);

  // Primary path: call PROD_URL endpoints (which run with server-side Firebase Admin SDK)
  const prodUrl = process.env.PROD_URL;
  const cronSecret = process.env.CRON_SECRET;
  if (prodUrl && cronSecret) {
    const cleanBase = prodUrl.replace(/\/$/, '');

    // If direct REST odds sync was skipped (no service account in CI), trigger /api/force-sync via Admin SDK
    if (options.needsForceSync) {
      try {
        const fsRes = await fetch(`${cleanBase}/api/force-sync`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cronSecret}` },
        });
        if (fsRes.ok) {
          const fsJson = await fsRes.json();
          console.log(`  ✓ Synced live odds via /api/force-sync (${fsJson.totalGames ?? 0} game(s))`);
        } else {
          const msg = `/api/force-sync returned HTTP ${fsRes.status}`;
          errors.push(msg);
          console.warn(`  ⚠️ ${msg}`);
        }
      } catch (e) {
        errors.push(`/api/force-sync: ${e.message}`);
        console.warn('  ⚠️ /api/force-sync failed:', e.message);
      }
    }

    // Sync active player props (NBA, NFL, EPL) with skipSnapshot=true so
    // publishPlayerPropsSnapshot() runs ONCE below in /api/publish-snapshots
    // instead of re-reading the entire player_props collection after each sport.
    for (const sp of ['nba', 'nfl', 'epl']) {
      try {
        const extra = sp === 'nba' ? '&skipSnapshot=true' : '&skipSnapshot=true&skipCleanup=true';
        const pRes = await fetch(`${cleanBase}/api/sync-player-props?sport=${sp}${extra}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cronSecret}` },
        });
        if (pRes.ok) {
          const pJson = await pRes.json();
          console.log(`  ✓ Synced ${pJson.count ?? 0} ${sp.toUpperCase()} player props across ${pJson.eventsSynced ?? 0} event(s)`);
        } else {
          const errBody = await pRes.text().catch(() => '');
          const msg = `/api/sync-player-props?sport=${sp} returned HTTP ${pRes.status} ${errBody.slice(0, 200)}`;
          errors.push(msg);
          console.warn(`  ⚠️ ${msg}`);
        }
      } catch (e) {
        errors.push(`/api/sync-player-props?sport=${sp}: ${e.message}`);
        console.warn(`  ⚠️ /api/sync-player-props?sport=${sp} failed:`, e.message);
      }
    }

    try {
      const gradeRes = await fetch(`${cleanBase}/api/cron/grade-bets`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cronSecret}` },
      });
      if (gradeRes.ok) {
        const gradeJson = await gradeRes.json();
        console.log('  ✓ Graded pending user bets via /api/cron/grade-bets:', JSON.stringify(gradeJson));
      } else {
        const msg = `/api/cron/grade-bets returned HTTP ${gradeRes.status}`;
        errors.push(msg);
        console.warn(`  ⚠️ ${msg}`);
      }
    } catch (e) {
      errors.push(`/api/cron/grade-bets: ${e.message}`);
      console.warn('  ⚠️ /api/cron/grade-bets call failed:', e.message);
    }

    try {
      const res = await fetch(`${cleanBase}/api/publish-snapshots`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cronSecret}` },
      });
      if (res.ok) {
        const json = await res.json();
        console.log('  ✓ Published all snapshots via /api/publish-snapshots:', JSON.stringify(json.results || {}));
        return { results: json.results || {}, errors };
      }
      const msg = `/api/publish-snapshots returned HTTP ${res.status}`;
      errors.push(msg);
      console.warn(`  ⚠️ ${msg}`);
    } catch (e) {
      errors.push(`/api/publish-snapshots: ${e.message}`);
      console.warn('  ⚠️ /api/publish-snapshots call failed:', e.message);
    }

    if (!isAdmin) {
      return { results, errors };
    }
  } else {
    console.warn('  ⚠️ PROD_URL and/or CRON_SECRET not set — skipping HTTP API sync/publish calls.');
  }

  if (!isAdmin) {
    const msg = 'No service account credentials available to write snapshots directly to Firestore.';
    errors.push(msg);
    console.warn(`  ⚠️ ${msg}`);
    return { results, errors };
  }

  // Direct Service-Account REST publish for model_predictions
  try {
    let predictions = await getCollection(token, 'model_predictions', 500, 3);
    predictions.sort((a, b) => new Date(b.startTime || 0).getTime() - new Date(a.startTime || 0).getTime());
    while (predictions.length > 50 && Buffer.byteLength(JSON.stringify(predictions), 'utf8') > MAX_BYTES - 10000) {
      predictions = predictions.slice(0, Math.floor(predictions.length * 0.85));
    }
    const payload = {
      version: 1,
      name: 'model_predictions',
      updatedAt: new Date().toISOString(),
      count: predictions.length,
      byteSize: Buffer.byteLength(JSON.stringify(predictions), 'utf8'),
      data: predictions,
    };
    await batchSetDocs(token, 'snapshots', [{ id: 'model_predictions', data: payload }]);
    results.model_predictions = { count: predictions.length, byteSize: payload.byteSize };
    console.log(`  ✓ Published snapshots/model_predictions (${predictions.length} items, ${(payload.byteSize / 1024).toFixed(1)} KB)`);
  } catch (e) {
    errors.push(`snapshots/model_predictions: ${e.message}`);
    console.warn('  ⚠️ Failed to publish snapshots/model_predictions:', e.message);
  }

  // Direct Service-Account REST publish for player_props (split by sport + legacy combined doc)
  try {
    const now = Date.now();
    const minIso = new Date(now).toISOString();
    const maxIso = new Date(now + 48 * 60 * 60 * 1000).toISOString();
    const allProps = await getCollection(token, 'player_props', 300, 4);
    const upcomingProps = allProps.filter(p => p.commenceTime && p.commenceTime > minIso && p.commenceTime <= maxIso);

    const trimList = (list) => {
      let out = [...list];
      while (out.length > 50 && Buffer.byteLength(JSON.stringify(out), 'utf8') > MAX_BYTES - 10000) {
        out = out.slice(0, Math.floor(out.length * 0.85));
      }
      return out;
    };

    const updatedAt = new Date().toISOString();
    const docsToWrite = [];

    for (const sport of ['NBA', 'NFL', 'EPL']) {
      const sportProps = trimList(upcomingProps.filter(p => String(p.sport || '').toUpperCase() === sport));
      const docId = `player_props_${sport.toLowerCase()}`;
      const byteSize = Buffer.byteLength(JSON.stringify(sportProps), 'utf8');
      docsToWrite.push({
        id: docId,
        data: {
          version: 1,
          name: docId,
          updatedAt,
          count: sportProps.length,
          byteSize,
          data: sportProps,
        },
      });
      results[docId] = { count: sportProps.length, byteSize };
      console.log(`  ✓ Prepared snapshots/${docId} (${sportProps.length} items, ${(byteSize / 1024).toFixed(1)} KB)`);
    }

    const combinedProps = trimList(upcomingProps);
    const combinedBytes = Buffer.byteLength(JSON.stringify(combinedProps), 'utf8');
    docsToWrite.push({
      id: 'player_props',
      data: {
        version: 1,
        name: 'player_props',
        updatedAt,
        count: combinedProps.length,
        byteSize: combinedBytes,
        data: combinedProps,
      },
    });

    await batchSetDocs(token, 'snapshots', docsToWrite);
    results.player_props = { count: combinedProps.length, byteSize: combinedBytes };
    console.log(`  ✓ Published snapshots/player_props + per-sport docs (${combinedProps.length} total upcoming, ${(combinedBytes / 1024).toFixed(1)} KB combined)`);
  } catch (e) {
    errors.push(`snapshots/player_props: ${e.message}`);
    console.warn('  ⚠️ Failed to publish snapshots/player_props:', e.message);
  }

  return { results, errors };
}

// ─────────────────────────────────────────────────────────────────────────────
// MASTER RUNNER ENTRYPOINT
// ─────────────────────────────────────────────────────────────────────────────
async function runDailyMasterSync() {
  const startTime = Date.now();
  const phaseErrors = [];
  console.log('================================================================');
  console.log('🏆 STATLOQ MASTER DAILY AUTOMATION RUNNER');
  console.log('Time:', new Date().toISOString());
  console.log('================================================================');

  const authCtx = await getAuthContext();
  const { token, isAdmin, mode } = authCtx;
  if (isAdmin) {
    console.log('🔑 Authenticated to Firestore REST with Service Account (Admin write access).');
  } else {
    console.warn(`⚠️ Firestore auth mode is '${mode}' — direct REST writes are blocked by admin-only firestore.rules.`);
    console.warn('   Add FIREBASE_SERVICE_ACCOUNT_KEY (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in GitHub Secrets to enable direct Phase 1-3 writes.');
    console.warn('   Continuing directly to Phase 4 (PROD_URL + CRON_SECRET Admin API sync)...');
  }

  let gradingRes = { gradedCount: 0, hits: 0, misses: 0 };
  let oddsRes = { totalOddsGames: 0, remainingCredits: null, bySport: {} };
  let modelsRes = { totalPredictions: 0, signalsSummary: {} };
  let needsForceSync = !isAdmin;
  let nbaEngineHandled = false;

  const prodUrl = process.env.PROD_URL ? process.env.PROD_URL.replace(/\/$/, '') : '';
  const cronSecret = process.env.CRON_SECRET || '';

  // Step 1-2 (REST): Require Service Account Admin writes under hardened firestore.rules
  if (isAdmin) {
    try {
      gradingRes = await phase1GradeAccuracy(token);
    } catch (e) {
      phaseErrors.push(`Phase 1 (grade accuracy): ${e.message}`);
      console.error('⚠️ Phase 1 error (continuing):', e.message);
    }

    try {
      oddsRes = await phase2IngestOdds(token);
    } catch (e) {
      needsForceSync = true;
      phaseErrors.push(`Phase 2 (ingest odds): ${e.message}`);
      console.error('⚠️ Phase 2 error (continuing to Phase 4):', e.message);
    }
  }

  // Step 3a (ALWAYS runs via Admin API — NOT gated on CI service account auth!):
  // Daily NBA team game log sync + power ratings refresh.
  // Self-healing: checks whether ratings were already refreshed today in America/New_York
  // so the 2nd daily run avoids redundant scrapes while automatically retrying if morning failed.
  if (prodUrl && cronSecret) {
    const formatNyDate = (d) =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(d);
    const todayNy = formatNyDate(new Date());
    const forceRatings = process.argv.includes('--force-ratings');
    let ratingsAlreadyFreshToday = false;

    if (!forceRatings) {
      try {
        const snapRes = await fetch(
          `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/system/nba_power_ratings?key=${API_KEY}`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} }
        );
        if (snapRes.ok) {
          const docJson = await snapRes.json();
          const calcAt = docJson.fields?.calculatedAt?.stringValue || '';
          const teamsCount = parseInt(docJson.fields?.teamsCount?.integerValue || '0', 10);
          if (calcAt && teamsCount >= 28 && formatNyDate(new Date(calcAt)) === todayNy) {
            ratingsAlreadyFreshToday = true;
            console.log(`\n📊 NBA power ratings already refreshed today (${calcAt}, ${teamsCount} teams) — skipping duplicate team log sync.`);
          }
        }
      } catch {
        // Proceed with refresh if check fails
      }
    }

    if (!ratingsAlreadyFreshToday) {
      console.log('\n🏀 Syncing all 30 NBA team game logs before refreshing power ratings...');
      let totalTeamsSynced = 0;
      let batchFailures = 0;

      for (const batch of [1, 2, 3]) {
        try {
          const nbaSyncRes = await fetch(`${prodUrl}/api/sync-all-nba-teams`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cronSecret}`,
            },
            body: JSON.stringify({ batch }),
            signal: AbortSignal.timeout(120000),
          });
          if (!nbaSyncRes.ok) {
            batchFailures++;
            const errTxt = await nbaSyncRes.text().catch(() => '');
            phaseErrors.push(`NBA team sync batch ${batch}: HTTP ${nbaSyncRes.status} ${errTxt.slice(0, 120)}`);
            console.error(`  ❌ NBA team sync batch ${batch} failed (HTTP ${nbaSyncRes.status}).`);
          } else {
            const json = await nbaSyncRes.json().catch(() => ({}));
            const synced = Number(json.successCount ?? 0);
            totalTeamsSynced += synced;
            console.log(`  ✓ NBA team sync batch ${batch}: ${synced} team(s) synced${json.failedCount ? `, ${json.failedCount} failed` : ''}`);
            if (json.failedCount > 0) {
              batchFailures++;
              phaseErrors.push(`NBA team sync batch ${batch}: failed teams ${(json.failedTeams || []).join(', ')}`);
            }
          }
        } catch (e) {
          batchFailures++;
          phaseErrors.push(`NBA team sync batch ${batch}: ${e.message}`);
          console.error(`  ❌ NBA team sync batch ${batch} error:`, e.message);
        }
      }

      if (totalTeamsSynced >= 25) {
        console.log(`  ✅ NBA team logs synced (${totalTeamsSynced}/30 teams).`);
      } else if (batchFailures > 0) {
        console.error(`  ❌ Only ${totalTeamsSynced}/30 NBA teams synced cleanly.`);
      }

      console.log('\n📊 Refreshing NBA power ratings...');
      try {
        const prRes = await fetch(`${prodUrl}/api/calculate-power-ratings`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cronSecret}` },
          signal: AbortSignal.timeout(120000),
        });
        const prJson = await prRes.json().catch(() => ({}));
        if (!prRes.ok || prJson.success === false) {
          phaseErrors.push(`Power ratings refresh failed: HTTP ${prRes.status} ${prJson.error || ''}`.trim());
          console.error(`  ❌ Power ratings refresh failed (HTTP ${prRes.status}):`, prJson.error || prJson);
        } else {
          console.log(`  ✅ Power ratings updated (${prJson.updatedCount ?? prJson.teamsCount ?? 30} teams, ${prJson.gamesAnalyzed ?? '?'} games).`);
        }
      } catch (e) {
        phaseErrors.push(`Power ratings refresh error: ${e.message}`);
        console.error('  ❌ Power ratings refresh error:', e.message);
      }
    }

    // Run the NBA engine with Early Look -> Official lifecycle & injury-change lock
    console.log('\n🧠 Running NBA engine (mode=auto: Early Look -> Official at slate lock)...');
    try {
      const nbaRes = await fetch(`${prodUrl}/api/run-nba-engine?mode=auto&windowHours=4&publish=false`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cronSecret}` },
        signal: AbortSignal.timeout(120000),
      });
      const nbaJson = await nbaRes.json().catch(() => ({}));
      if (nbaRes.ok && nbaJson.success) {
        nbaEngineHandled = true;
        console.log(
          `  ✅ NBA engine complete: ${nbaJson.totalGames ?? 0} game(s) ` +
          `(Early Look: ${nbaJson.earlyLookCount ?? 0}, Official: ${nbaJson.officialCount ?? 0}, ` +
          `Promoted: ${nbaJson.promotedCount ?? 0}, Injury Changes: ${nbaJson.injuryChangedCount ?? 0})`
        );
      } else {
        phaseErrors.push(`NBA engine returned HTTP ${nbaRes.status} ${nbaJson.error || ''}`.trim());
        console.error(`  ❌ NBA engine failed (HTTP ${nbaRes.status}):`, nbaJson.error || nbaJson);
      }
    } catch (e) {
      phaseErrors.push(`NBA engine error: ${e.message}`);
      console.error('  ❌ NBA engine error:', e.message);
    }
  } else {
    console.warn('  ⚠️ PROD_URL and/or CRON_SECRET not set — skipping NBA rankings & engine API steps.');
  }

  // Step 3b (REST): Non-NBA models (plus NBA fallback if engine API failed)
  if (isAdmin) {
    try {
      modelsRes = await phase3RunModels(token, {
        skipSports: nbaEngineHandled ? ['NBA'] : [],
      });
    } catch (e) {
      phaseErrors.push(`Phase 3 (run models): ${e.message}`);
      console.error('⚠️ Phase 3 error (continuing to Phase 4):', e.message);
    }
  }

  // Step 4: Always run props sync, bet grading & snapshot publish (via PROD_URL Admin SDK or Service Account)
  const phase4Res = await phase4PublishSnapshots(authCtx, { needsForceSync });
  if (phase4Res?.errors?.length) {
    for (const err of phase4Res.errors) phaseErrors.push(`Phase 4: ${err}`);
  }

  const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log('\n================================================================');
  console.log(phaseErrors.length === 0 ? '🎉 MASTER DAILY SYNC COMPLETE!' : `⚠️ MASTER DAILY SYNC FINISHED WITH ${phaseErrors.length} ERROR(S)`);
  console.log(`Auth Mode:             ${mode}`);
  console.log(`Duration:              ${durationSec}s`);
  console.log(`Games Graded:          ${gradingRes.gradedCount} (${gradingRes.hits} Hits / ${gradingRes.misses} Misses)`);
  console.log(`Odds Synced:           ${oddsRes.totalOddsGames} fixtures`);
  if (oddsRes.remainingCredits !== null && oddsRes.remainingCredits !== undefined) {
    console.log(`Odds Credits Left:     ${oddsRes.remainingCredits}`);
  }
  if (oddsRes.bySport && Object.keys(oddsRes.bySport).length > 0) {
    const sportSummary = Object.entries(oddsRes.bySport)
      .map(([sp, info]) => `${sp}=${info.status}(${info.count})`)
      .join(', ');
    console.log(`By Sport:              ${sportSummary}`);
  }
  console.log(`Predictions Generated: ${modelsRes.totalPredictions}`);
  if (phaseErrors.length > 0) {
    console.error('Errors:');
    for (const err of phaseErrors) console.error(`  - ${err}`);
  }
  console.log('================================================================\n');

  if (phaseErrors.length > 0) {
    process.exit(1);
  }
}

if (require.main === module) {
  runDailyMasterSync().catch(err => {
    console.error('❌ Master sync fatal error:', err);
    process.exit(1);
  });
}

module.exports = { runDailyMasterSync };
