// 첫 화면
import { load, onPage } from './router';

onPage(() => {
  if (!document.querySelector('.rail')) return;
  const search = document.getElementById('search') as HTMLInputElement;
  const rails = [...document.querySelectorAll<HTMLElement>('.rail')];
  const open = new Set(rails.filter((rail) => rail.classList.contains('open')).map((rail) => rail.id));
  // 뒤로 가기로 돌아왔을 때 이 모습 그대로 다시 보이게 적어 둔다.
  const keep = () => history.replaceState({ open: [...open], word: search.value }, '');
  // 펼친 노선의 글은 누르기 전에 받아 둔다.
  const ready = () => rails.filter((rail) => open.has(rail.id)).forEach((rail) => rail.querySelectorAll('a').forEach((a) => load(a.pathname)));

  const show = () => {
    const word = search.value.trim().toLowerCase();
    for (const rail of rails) {
      const stops = [...rail.querySelectorAll('li')];
      const shown = stops.filter((li) => li.querySelector('a')!.dataset.title!.includes(word));
      for (const li of stops) {
        li.hidden = !shown.includes(li);
        // 걸러 낸 뒤에도 노선은 첫 역에서 시작해 마지막 역에서 끝난다.
        li.classList.toggle('start', li === shown[0]);
        li.classList.toggle('end', li === shown.at(-1));
      }
      rail.hidden = !shown.length;
      // 찾는 동안에는 맞는 글이 있는 노선을 모두 펼치고, 검색어를 지우면 원래대로 접는다.
      const on = !!word || open.has(rail.id);
      const button = rail.querySelector('button')!;
      rail.classList.toggle('open', on);
      button.setAttribute('aria-expanded', String(on));
      button.disabled = !!word;
    }
    document.querySelectorAll<HTMLElement>('.area').forEach((area) => (area.hidden = !area.querySelector('.rail:not([hidden])')));
    const none = rails.every((rail) => rail.hidden);
    document.getElementById('route')!.hidden = none;
    document.getElementById('empty')!.hidden = !none;
  };

  // 바뀌기 전 자리를 재어 두었다가 새 자리까지 미끄러지게 한다. 움직이는 도중에 또 눌러도 그 자리에서 이어진다.
  const box = (el: Element) => el.getClientRects()[0] as DOMRect | undefined;
  const glide = (change: () => void) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return change();
    const blocks = [...document.querySelectorAll('.area h2, .line-name, .site-footer')];
    const stops = rails.flatMap((rail) => [...rail.querySelectorAll('li')].map((li) => ({ rail, li, dot: li.querySelector('i')!, name: li.querySelector('span')! })));
    const measure = () => ({
      open: new Set(rails.filter((rail) => rail.classList.contains('open'))),
      blocks: blocks.map(box),
      stops: stops.map(({ li, dot }) => ({ li: box(li), dot: box(dot) })),
    });
    const was = measure();
    document.getAnimations().forEach((a) => a.cancel());
    change();
    const now = measure();

    const move = { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
    const enter = { duration: 320, delay: 140, easing: 'ease-out', fill: 'backwards' } as const;
    blocks.forEach((el, n) => {
      const [a, b] = [was.blocks[n], now.blocks[n]];
      if (!b) return;
      if (!a) el.animate([{ opacity: 0 }, {}], enter);
      else if (a.top !== b.top) el.animate([{ transform: `translateY(${a.top - b.top}px)` }, {}], move);
    });
    stops.forEach(({ rail, li, dot, name }, n) => {
      const [a, b] = [was.stops[n], now.stops[n]];
      if (!b.dot || !b.li) return;
      if (!a.dot || !a.li) return void li.animate([{ opacity: 0 }, {}], enter);
      const [x, y] = [a.dot.left - b.dot.left, a.dot.top - b.dot.top];
      const turned = was.open.has(rail) !== now.open.has(rail);
      if (!turned && !x && !y) return;
      const from = `translate(${x}px, ${y}px)`;
      dot.animate([{ transform: `${from} scale(${a.dot.width / b.dot.width})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], move);
      // 첫 줄의 노선은 역을 따라 늘고 줄며, 나머지 줄은 역이 자리를 잡을 때 나타난다.
      const first = rail.querySelector('li:not([hidden])')!;
      const level = a.li.top === was.stops[stops.findIndex((s) => s.li === first)].li?.top && b.li.top === box(first)?.top;
      li.animate([level ? { transform: `${from} scaleX(${a.li.width / b.li.width})` } : { opacity: 0 }, {}], { ...(level ? move : { ...enter, delay: 220 }), pseudoElement: '::before' });
      // 접을 때는 이름을 바로 치워, 모여드는 역 위에 겹치지 않게 한다.
      if (!now.open.has(rail)) name.getAnimations().forEach((a) => a.cancel());
      else name.animate(turned ? [{ opacity: 0, transform: 'translateY(10px)' }, {}] : [{ transform: from }, {}], turned ? { ...enter, delay: 120 + 18 * [...li.parentElement!.children].indexOf(li) } : move);
    });
  };

  for (const rail of rails) {
    rail.querySelector('button')!.addEventListener('click', () => {
      open.delete(rail.id) || open.add(rail.id);
      keep();
      ready();
      glide(show);
    });
  }
  // 첫 화면에서 블로그 이름을 누르면 처음 모습으로 접는다.
  document.querySelector('.brand')!.addEventListener('click', (e) => {
    if ((e as MouseEvent).metaKey || (e as MouseEvent).ctrlKey || (e as MouseEvent).shiftKey) return;
    e.preventDefault();
    open.clear();
    search.value = '';
    history.replaceState(null, '', '/');
    glide(() => (show(), scrollTo(0, 0)));
  });
  let wait: number;
  search.addEventListener('input', () => {
    clearTimeout(wait);
    wait = setTimeout(() => (keep(), glide(show)), 120);
  });
  // 뒤로 가기로 돌아오면 검색어와 걸러진 상태도 맞춘다.
  search.value = history.state?.word ?? search.value;
  if (search.value) show();
  ready();
});
