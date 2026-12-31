// 블로그 안에서 옮겨 갈 때 문서를 새로 열지 않고 내용만 바꾼다.
// 새 문서를 열면 글꼴과 스타일, 브라우저 확장 프로그램까지 다시 준비하느라 움직이는 도중에 끊긴다.
// Navigation API가 없는 브라우저에서는 평소처럼 문서를 새로 연다.
const { navigation } = window;
const still = matchMedia('(prefers-reduced-motion: reduce)');

// 지금 화면과 같은 스타일과 스크립트를 쓰는 문서인지 본다. 블로그가 새로 배포되면 파일 이름이 바뀐다.
const files = [...document.head.querySelectorAll('link[rel=stylesheet][href^="/"], script[src^="/"]')].map((el) => (el.getAttribute('href') ?? el.getAttribute('src'))!);
const fits = (html: string) => files.every((file) => html.includes(file));
// 이 탭을 연 뒤에 블로그가 새로 배포됐으면 켜진다. 그때부터는 문서를 새로 열고, 효과는 브라우저의 문서 사이 전환에 맡긴다.
let stale = false;

// 링크에 마우스를 올릴 때 미리 받아, 누르면 바로 바꾼다. 배포 전에 받아 둔 옛 문서가 브라우저에 남아 있으면 새로 받는다.
const get = (path: string, cache?: RequestCache) => fetch(path, { cache }).then((r) => (r.ok ? r.text() : Promise.reject(r.status)));
const pages = new Map<string, Promise<string>>();
export const load = (path: string) => {
  if (!pages.has(path)) {
    const page = get(path).then((html) => (fits(html) ? html : get(path, 'reload')));
    pages.set(path, page);
    page.then((html) => (stale ||= !fits(html)), () => pages.delete(path));
  }
  return pages.get(path)!;
};
const ahead = (e: Event) => {
  const link = (e.target as Element).closest?.('a');
  if (navigation && link?.origin === location.origin && link.pathname !== location.pathname) load(link.pathname);
};
for (const type of ['pointerover', 'pointerdown', 'focusin']) addEventListener(type, ahead, { passive: true });

// 화면마다 할 일을 맡긴다. 처음 열 때와 내용이 바뀔 때마다 부르고, 떠날 때 signal로 정리한다.
let stay = new AbortController();
const starts = new Set<(signal: AbortSignal) => void>();
export const onPage = (start: (signal: AbortSignal) => void) => {
  starts.add(start);
  start(stay.signal);
};

const seen = (el: Element) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };

// 화면 아래에 숨은 본문은 움직임이 끝난 뒤에 그린다. 긴 글을 통째로 그리면 움직이는 내내 프레임마다 10ms 넘게 든다.
const blocks = () => [...document.querySelectorAll<HTMLElement>('.prose > *, .around')];
const show = (els: HTMLElement[]) => els.forEach((el) => {
  el.classList.remove('later');
  el.style.height = '';
});
// 한꺼번에 그리면 그 순간 스크롤이 멈칫하므로 화면에 가까운 곳부터 조금씩 그린다.
const draw = () => {
  const far = (el: Element) => Math.abs(el.getBoundingClientRect().top - innerHeight / 2);
  const rest = [...document.querySelectorAll<HTMLElement>('.later')].map((el) => [far(el), el] as const).sort(([a], [b]) => a - b).map(([, el]) => el);
  show(rest.splice(0, 12));
  if (rest.length) requestAnimationFrame(draw);
};
const later = () => {
  const all = blocks();
  const step = 12;
  all.slice(step).forEach((el) => el.classList.add('later'));
  for (let i = step; i < all.length && all[i].getBoundingClientRect().top + scrollY < innerHeight; i += step) show(all.slice(i, i + step));
  // 기다리지 않고 바로 읽어 내려가면 그때 그린다.
  for (const type of ['wheel', 'touchmove', 'keydown']) addEventListener(type, draw, { once: true, passive: true, signal: stay.signal });
};

// 떠날 때 덩어리마다 높이를 적어 두고, 화면 밖은 그 높이만큼 비워 둔다. 자리가 그대로라 뒤로 가기로 돌아와도 읽던 곳이 나온다.
// 댓글창은 늦게 뜨므로 그 높이도 적어 둔다.
const heights = new Map<string, { width: number; list: number[]; comments: number }>();
const comments = () => document.querySelector<HTMLElement>('.giscus');
const hold = (keep: HTMLElement[] = []) => {
  const { width, list, comments: height } = heights.get(shown) ?? {};
  const all = blocks();
  if (width !== innerWidth || list?.length !== all.length) return;
  if (height) comments()!.style.minHeight = `${height}px`;
  all.forEach((el, i) => {
    if (keep.includes(el)) return;
    el.classList.add('later');
    el.style.height = `${list[i]}px`;
  });
};
const leave = () => {
  if (document.querySelector('.later')) return;
  const all = blocks();
  heights.set(shown, { width: innerWidth, list: all.map((el) => el.getBoundingClientRect().height), comments: comments()?.offsetHeight ?? 0 });
  hold(all.filter(seen));
};

const swap = (next: Document, wait?: () => void) => {
  stay.abort();
  stay = new AbortController();
  document.documentElement.classList.remove('first');
  document.title = next.title;
  const facts = 'meta[name=description], meta[property], link[rel=canonical]';
  document.querySelectorAll(facts).forEach((el) => el.remove());
  document.head.append(...next.querySelectorAll(facts));
  document.body.replaceWith(next.body);
  // 옮겨 온 script는 실행되지 않으므로 새로 만들어 넣는다.
  for (const old of document.body.querySelectorAll('script')) {
    const script = document.createElement('script');
    for (const { name, value } of old.attributes) script.setAttribute(name, value);
    script.text = old.text;
    old.replaceWith(script);
  }
  wait?.();
  starts.forEach((start) => start(stay.signal));
};

// 고른 역의 점에 here라는 이름을 붙여, 다음 화면의 지금 역 자리로 옮겨 가게 한다. 돌아올 때는 반대로 한다.
// 화면 밖에 있는 것은 이름을 떼어, 멀리서 날아오지 않게 한다.
const ride = (path: string) => {
  const named = new Map([...document.querySelectorAll<HTMLElement>('.line-name .pull, .track, .here')].filter((el) => !seen(el)).map((el) => [el, 'none']));
  const stop = [...document.querySelectorAll<HTMLAnchorElement>('.rail a, .around a')].find((a) => a.pathname === path)?.querySelector('i');
  if (stop && seen(stop)) {
    const here = document.querySelector<HTMLElement>('.here');
    if (here) named.set(here, 'none');
    named.set(stop, 'here');
  }
  named.forEach((name, el) => (el.style.viewTransitionName = name));
  return () => named.forEach((_, el) => (el.style.viewTransitionName = ''));
};
const way = (path: string) => {
  const stops = [...document.querySelectorAll<HTMLAnchorElement>('.track a')];
  const was = stops.findIndex((a) => a.pathname === path);
  const is = stops.findIndex((a) => a.ariaCurrent);
  return was >= 0 ? (was < is ? 'next' : 'prev') : document.querySelector('.sign') ? 'enter' : 'back';
};

// 새 글은 홈에서 노선을 펼칠 때처럼 제목부터 문단까지 차례로 들어온다. 같은 노선의 글이면 노선이 가는 쪽에서 들어온다.
const enter = (type: string) => {
  const translate = { enter: '0 10px', next: '20px', prev: '-20px' }[type];
  if (!translate) return [];
  const parts = [...document.querySelectorAll('.sign h1, .sign time, .toc, .prose > :not(.later)')].filter(seen);
  return parts.map((el, n) => el.animate([{ opacity: 0, translate }, {}], { duration: 340, delay: 70 + 18 * n, easing: 'ease-out', fill: 'backwards' }));
};

// 브라우저는 옮겨 가는 요소의 크기까지 매번 계산해, 글을 그리느라 바쁘면 움직임도 같이 멈춘다.
// 크기 변화를 transform으로 바꿔 적으면 화면을 합치는 쪽에서 따로 움직인다.
const light = () => {
  for (const { effect } of document.getAnimations()) {
    if (!(effect instanceof KeyframeEffect) || !effect.pseudoElement?.startsWith('::view-transition-group')) continue;
    const [a, b] = effect.getKeyframes();
    const [w, h, W, H] = [a.width, a.height, b.width, b.height].map((v) => parseFloat(`${v}`));
    if (!(w > 0 && h > 0 && W > 0 && H > 0)) continue;
    const start = `translate(${(w - W) / 2}px, ${(h - H) / 2}px) ${a.transform === 'none' ? '' : a.transform} scale(${w / W}, ${h / H})`;
    effect.setKeyframes([{ transform: start, easing: a.easing }, { transform: b.transform }]);
  }
};

let shown = location.pathname;
let clear = () => {};
let moving: ViewTransition | undefined;

// 날아가던 도중에 다른 역을 누르면, 점이 끝자리로 튀지 않고 떠 있던 자리에서 방향을 튼다.
const turn = () => {
  const here = document.querySelector<HTMLElement>('.here');
  const dot = moving && getComputedStyle(document.documentElement, '::view-transition-group(here)');
  if (!here || !dot?.transform.startsWith('matrix')) return;
  const { e, f } = new DOMMatrix(dot.transform);
  const { left, top, width, height } = here.getBoundingClientRect();
  here.style.translate = `${e + parseFloat(dot.width) / 2 - left - width / 2}px ${f + parseFloat(dot.height) / 2 - top - height / 2}px`;
};

// 움직이는 동안 Chrome은 누른 자리의 링크를 찾지 못한다. 그 자리에 다른 링크가 있으면 대신 누른다.
addEventListener('click', async (e) => {
  if (!moving || e.target !== document.documentElement || e.detail > 1 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = [...document.querySelectorAll<HTMLElement>('a, button')].find((el) => {
    const r = el.getBoundingClientRect();
    return r.left <= e.clientX && e.clientX <= r.right && r.top <= e.clientY && e.clientY <= r.bottom;
  });
  if (!link || link.ariaCurrent === 'page') return;
  // 글로 가는 링크는 지금 움직임에서 다음 움직임으로 바로 이어진다. 노선 펼치기는 움직임이 끝나야 자리를 잴 수 있다.
  if (link.matches('button')) {
    moving.skipTransition();
    await moving.finished;
  }
  link.click();
});

addEventListener('pageswap', (e) => {
  if (e.viewTransition && e.activation?.entry.url) ride(new URL(e.activation.entry.url).pathname);
});

navigation?.addEventListener('navigate', (e) => {
  const { pathname, hash } = new URL(e.destination.url);
  if (!e.canIntercept || e.navigationType === 'reload' || e.downloadRequest !== null || e.formData) return;
  if (pathname === shown && pathname === location.pathname) {
    // 지금 보고 있는 글을 또 누르면 다시 열지 않고 맨 위로만 간다.
    if (!e.destination.sameDocument) e.intercept({ async handler() {} });
    return;
  }
  if (stale) return;
  e.intercept({
    scroll: 'manual',
    async handler() {
      const html = await load(pathname).catch(() => '');
      if (e.signal.aborted) return;
      const next = new DOMParser().parseFromString(html, 'text/html');
      // 없는 글이거나 그사이 블로그가 새로 배포됐으면 문서를 새로 연다.
      if (!next.getElementById('route') || !fits(html)) {
        stale = true;
        return hash ? location.reload() : location.replace(location.href);
      }
      // 읽던 자리나 특정 절로 갈 때는 글의 정확한 높이가 필요하다.
      const top = e.navigationType !== 'traverse' && !hash;
      const animate = !!document.startViewTransition && !still.matches;
      const change = () => {
        shown = pathname;
        swap(next, animate ? (top ? later : e.navigationType === 'traverse' ? hold : undefined) : undefined);
        e.scroll();
        if (!top) show(blocks().filter(seen));
      };
      if (!animate) return change();
      clear();
      turn();
      leave();
      clear = ride(pathname);
      const transition = document.startViewTransition(() => {
        if (e.signal.aborted) return;
        const from = shown;
        change();
        clear = ride(from);
        const mine = clear;
        const type = way(from);
        transition.types.add(type);
        const parts = enter(type).map((part) => part.finished);
        transition.finished.finally(() => mine === clear && clear());
        Promise.allSettled([transition.finished, ...parts]).then(() => mine === clear && draw());
      });
      moving = transition;
      transition.finished.finally(() => moving === transition && (moving = undefined));
      transition.ready.then(light, () => {});
      await transition.updateCallbackDone;
    },
  });
});
