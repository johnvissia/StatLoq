import { SportName } from "./types";

export const sportKeyMapping: { [key: string]: string } = {
    'NBA': 'basketball_nba',
    'NFL': 'americanfootball_nfl',
    'MLB': 'baseball_mlb',
    'NHL': 'icehockey_nhl',
    'NCAAM': 'basketball_ncaab',
    'EPL': 'soccer_epl',
    'UCL': 'soccer_uefa_champs_league',
    'LALIGA': 'soccer_spain_la_liga',
    'BUNDESLIGA': 'soccer_germany_bundesliga',
    'SERIE A': 'soccer_italy_serie_a',
    'LIGUE 1': 'soccer_france_ligue_one',
};

// Create a reverse mapping to get SportName from sport_key
export const sportNameMapping: { [key: string]: SportName | undefined } = Object.entries(sportKeyMapping).reduce((acc, [name, key]) => {
    acc[key] = name as SportName;
    return acc;
}, {} as { [key: string]: SportName });
