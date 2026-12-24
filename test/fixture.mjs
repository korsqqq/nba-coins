// Ответ ESPN в том виде, в каком он приходит на самом деле, только с двумя матчами
const team = (homeAway, name, abbr, score) => ({ homeAway, score: String(score), team: { shortDisplayName: name, displayName: name, abbreviation: abbr, color: '1d428a', logo: `https://a.espncdn.com/${abbr}.png` } });
const p = (odds, line) => ({ close: { odds, line } });
const type = (name, state, completed) => ({ type: { name, state, completed, shortDetail: '' } });
const iso = (ms) => new Date(Date.now() + ms).toISOString().slice(0, 16) + 'Z';
export const espn = () => ({ events: [
  { id: '1', date: iso(36e5), status: type('STATUS_SCHEDULED', 'pre', false), competitions: [{
    competitors: [team('home', 'Knicks', 'NY', 0), team('away', 'Spurs', 'SA', 0)],
    odds: [{ moneyline: { home: p('+164'), away: p('-196') }, pointSpread: { home: p('-106', '+4.5'), away: p('-114', '-4.5') },
      total: { over: p('-105', 'o214.5'), under: p('-115', 'u214.5') } }] }] },
  { id: '2', date: iso(-864e5), status: type('STATUS_FINAL', 'post', true), competitions: [{ competitors: [team('home', 'Nets', 'BKN', 94), team('away', 'Heat', 'MIA', 90)] }] },
  { id: '3', date: iso(72e5), status: type('STATUS_SCHEDULED', 'pre', false), competitions: [{
    competitors: [team('home', 'Lakers', 'LAL', 0), team('away', 'Suns', 'PHX', 0)], odds: [{ moneyline: { home: p('OFF'), away: p('OFF') } }] }] },
  { id: 'broken' },
] });
