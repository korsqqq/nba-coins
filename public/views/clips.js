import { esc, time } from '../format.js';
import { tr, lang } from '../i18n.js';

// Видео матча: эфиры, обзоры и нарезки с YouTube. Список живёт рядом с карточкой, поэтому её обновление не прерывает ролик.
// К YouTube обращаемся только за картинками при открытии раздела, плеер загружается по нажатию
const GROUPS = [[['live'], tr('Эфиры')], [['recap'], tr('Обзоры матча')], [['player', 'moment'], tr('Моменты и игроки')], [['talk'], tr('Интервью')]];
export const KEEP = 50 * 3600e3; // двое суток после матча, как на сервере
const EVERY = 60e3;

export function createClips(host, load) {
  let list = null, drawn = '', now = null, timer = null, on = false, dead = false;
  host.innerHTML = '<div class="clip-play" hidden></div><div class="clip-list"></div>';
  const [stage, box] = host.children;
  const card = (v) => `<li><button data-clip="${esc(v.id)}"${v.id === now ? ' aria-current="true"' : ''}><span class="clip-pic"><img src="https://i.ytimg.com/vi/${esc(v.id)}/mqdefault.jpg" alt="" width="320" height="180" loading="lazy"><i aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></i></span><b>${esc(v.title)}</b><small>${esc(v.channel ?? 'YouTube')}, ${time(v.at)}</small></button></li>`;
  function draw(failed) {
    const html = !list ? `<p class="empty">${failed ? tr('Не получилось загрузить видео. Скоро попробуем ещё раз.') : tr('Загружаем…')}</p>`
      : !list.length ? `<p class="empty">${tr('Видео пока нет. Они появятся здесь сами, обычно через 10–30 минут после моментов.')}</p>`
        : `${GROUPS.map(([kinds, name]) => { const l = list.filter((v) => kinds.includes(v.kind)); return l.length ? `<h3>${name}</h3><ul class="clips">${l.map(card).join('')}</ul>` : ''; }).join('')}<p class="note">${tr('Ролики с YouTube-каналов команд и лиги. Подбираются автоматически и исчезают через 2 дня после матча.')}</p>`;
    if (html !== drawn) box.innerHTML = drawn = html;
  }
  async function refresh() {
    clearTimeout(timer);
    if (!document.hidden) { let failed = false; try { const r = await load(); if (Array.isArray(r)) list = r; } catch { failed = true; } if (dead) return; draw(failed); }
    if (on) timer = setTimeout(refresh, EVERY);
  }
  const stop = () => { now = null; stage.hidden = true; stage.innerHTML = ''; };
  function play(id) {
    const v = list?.find((x) => x.id === id); if (!v || !/^[\w-]{11}$/.test(id)) return;
    now = id; stage.hidden = false; stage.classList.toggle('tall', v.short);
    stage.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0&hl=${lang}" title="${esc(v.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
      <div class="clip-bar"><b>${esc(v.title)}</b><button class="link" data-clip-close>${tr('Закрыть видео')}</button></div><p class="note">${tr('Не запускается?')} <a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">${tr('Открыть на YouTube')}</a>. ${tr('Некоторые обзоры закрыты в отдельных странах.')}</p>`;
    draw(); stage.scrollIntoView({ block: 'nearest' });
  }
  host.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.clip) play(b.dataset.clip); else if ('clipClose' in b.dataset) { stop(); draw(); } });
  draw();
  return { open() { if (on) return; on = true; refresh(); }, hide() { if (!on) return; on = false; clearTimeout(timer); stop(); draw(); }, close() { dead = true; on = false; clearTimeout(timer); stop(); } };
}
