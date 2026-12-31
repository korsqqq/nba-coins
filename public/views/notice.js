// Письмо от «лиги»: конверт над матчами и ставками, по нажатию сверху опускается решение.
// Текст только английский, так задумано. Штраф здесь только написан, на деньги он не влияет.
const KEY = 'nba-notice', ID = 'NC-2026-001';
const seen = () => { try { return localStorage.getItem(KEY) === ID; } catch { return false; } };

export const letter = () => `<button class="letter${seen() ? '' : ' unread'}" data-notice lang="en">
    <svg viewBox="0 0 48 36" width="52" height="39" aria-hidden="true"><rect x="1.5" y="1.5" width="45" height="33" rx="5"/><path d="M3 5l21 16L45 5M3 32l14-14M45 32L31 18"/><circle cx="24" cy="21" r="6"/></svg>
    <span class="who"><small>Basketball Operations</small><b>Disciplinary Notice</b><span>Ilya “Btoom” · Flagrant Foul 1</span></span>${seen() ? '' : '<em>NEW</em>'}<i class="arrow" aria-hidden="true">›</i></button>`;

const stamp = `<svg class="stamp" viewBox="0 0 130 130" role="img" aria-label="Flagrant 1, foul assessed"><circle cx="65" cy="65" r="63" stroke-width="1.5"/><circle cx="65" cy="65" r="56" stroke-width="3"/>
  <path id="arc-top" d="M22 65a43 43 0 0 1 86 0" stroke="none"/><path id="arc-low" d="M15.5 65a49.5 49.5 0 0 0 99 0" stroke="none"/>
  <text font-size="13" font-weight="700" letter-spacing="2"><textPath href="#arc-top" startOffset="50%">FLAGRANT</textPath></text><text class="one" x="65" y="85">1</text><text font-size="9" letter-spacing="1"><textPath href="#arc-low" startOffset="50%">FOUL ASSESSED</textPath></text></svg>`;
const html = `<div class="notice-in">
  <header><img src="logo.svg" alt="" width="40" height="40"><b>NBA <em>Coins</em></b><span>2026–27</span><button data-close aria-label="Close">✕</button></header>
  <div class="title"><em>BASKETBALL OPERATIONS</em><h2 id="notice-name">Disciplinary Notice</h2><p>Official league communications</p></div>
  <section>
    <div class="case s"><span>CASE ${ID}</span><em>RULING ISSUED</em></div>
    <div class="accused s"><div><p>Unsportsmanlike conduct</p><h3>Ilya “Btoom”</h3><p>December 31, 2026</p></div>${stamp}</div>
    <div class="facts3 s"><div><span>Season fouls</span><b>1 / 2</b></div><div><span>Current fine</span><b>0%</b></div><div><span>Repeat offense</span><b><em>−15%</em></b></div></div>
    <div class="text s"><h4>Official statement</h4><p>Following a review of today’s incident, Ilya “Btoom” has been assessed his first <b>Flagrant Foul 1</b> of the season for unsportsmanlike conduct and publicly wishing for a fellow bettor’s bet to fail.</p></div>
    <blockquote class="s"><span>EXHIBIT A · CHAT INCIDENT</span>“Even though I also bet on the Spurs to win, after seeing Kors’s bet, I kind of want it to lose.”</blockquote>
    <div class="penalty s"><em>−15%</em><div><b>Penalty upon a second violation</b><p>Reduction in betting profits for the remainder of the season.</p></div></div>
    <p class="s">The League maintains a zero-tolerance policy toward such conduct and remains committed to protecting the integrity of the betting community.</p>
    <footer class="s"><b>NBA Coins Basketball Operations</b><em>DECISION FINAL · NO APPEAL</em></footer>
  </section></div>`;

let box = null;
function close() {
  if (box.classList.contains('up')) return;
  box.classList.add('up'); // уезжает обратно вверх
  Promise.allSettled(box.getAnimations().map((a) => a.finished)).then(() => box.close());
}
export function openNotice() {
  try { localStorage.setItem(KEY, ID); } catch { /* останется новым */ }
  if (!box) {
    box = document.createElement('dialog');
    Object.assign(box, { id: 'notice', lang: 'en', innerHTML: html });
    box.setAttribute('aria-labelledby', 'notice-name');
    document.body.append(box);
    box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('[data-close]')) close(); });
    box.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  }
  box.classList.remove('up');
  box.showModal();
  box.scrollTop = 0;
}
