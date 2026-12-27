// What a book's price actually settles on or costs, where that differs from the number on the screen.

// NHL totals settled on 60 minutes, without overtime. That is a different bet from the full-game total every other book
// posts: a tie after 60 minutes always adds one more goal, so Over 6.5 is worth less there and a fair price looks like
// a big edge. Measured on 7 games (2026-12-27) against Pinnacle, Circa and six US books: these books' no-vig Over is level
// at 5.5 (-0.8 to +0.4 points, where a 3-3 game is already over) and 5.9 to 7.0 points lower at 6.5 (where it is not).
// Seven of the eight also post no full-game moneyline. Their puck line at 1.5 settles the same either way, so it stays.
// Re-measure with tools/check-regulation.mjs; add a book here when it shows the same pattern.
export const NHL_REGULATION_TOTALS = new Set(['1xbet', 'tabtouch', 'unibet', 'virginbet', 'livescorebet', 'grosvenor', 'coolbet', 'casumo']);
export const comparable = (sport, book, market) => !(sport === 'nhl' && market === 't' && NHL_REGULATION_TOTALS.has(book));

// When the feed last confirmed each market at the book ({ ml, s, t } in ms; the older of the two sides). It rides along
// with a book's lines without being sent to browsers, so the boards' payload does not grow.
export const withConfirmed = (lines, L) => (lines && L?.confirmed ? Object.defineProperty(lines, 'confirmed', { value: L.confirmed, enumerable: false }) : lines);

// Exchanges that charge winners a commission the posted price does not include (the rate depends on the account).
// Kalshi and Polymarket are not here: their prices reach the board with the trading fee already inside. Every Kalshi
// price checked (234 of 234) equals a whole-cent contract plus its published fee, 0.07 x p x (1 - p), and Polymarket's
// match 0.05 x p x (1 - p), so taking a fee off again would count it twice.
export const BEFORE_COMMISSION = new Set(['betfair', 'matchbook', 'prophetx', 'novig', 'sporttrade']);
