// 블로그 안에서 옮겨 갈 때 문서를 새로 열지 않고 내용만 바꾼다.
// 새 문서를 열면 글꼴과 스타일, 브라우저 확장 프로그램까지 다시 준비하느라 움직이는 도중에 끊긴다.
// Navigation API가 없는 브라우저에서는 평소처럼 문서를 새로 연다.
const { navigation } = window;
const still = matchMedia('(prefers-reduced-motion: reduce)');

// 링크에 마우스를 올릴 때 미리 받아, 누르면 바로 바꾼다.
const pages = new Map<string, Promise<string>>();
export const load = (path: string) => {
  if (!pages.has(path)) {
    const page = fetch(path).then((r) => (r.ok ? r.text() : Promise.reject(r.status)));
    pages.set(path, page);
    page.catch(() => pages.delete(path));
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

const swap = (next: Document) => {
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
  starts.forEach((start) => start(stay.signal));
};

// 고른 역의 점에 here라는 이름을 붙여, 다음 화면의 지금 역 자리로 옮겨 가게 한다. 돌아올 때는 반대로 한다.
// 화면 밖에 있는 것은 이름을 떼어, 멀리서 날아오지 않게 한다.
const ride = (path: string) => {
  const seen = (el: Element) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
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

const styles = (doc: Document) => [...doc.querySelectorAll('link[rel=stylesheet]')].map((el) => el.getAttribute('href')).join();
let shown = location.pathname;
let clear = () => {};

navigation?.addEventListener('navigate', (e) => {
  const { pathname } = new URL(e.destination.url);
  if (!e.canIntercept || e.navigationType === 'reload' || e.downloadRequest !== null || e.formData || (pathname === shown && pathname === location.pathname)) return;
  e.intercept({
    scroll: 'manual',
    async handler() {
      const next = await load(pathname).then((html) => new DOMParser().parseFromString(html, 'text/html'), () => null);
      if (e.signal.aborted) return;
      // 없는 글이거나 그사이 블로그가 새로 배포됐으면 문서를 새로 연다.
      if (!next?.getElementById('route') || styles(next) !== styles(document)) return location.reload();
      const change = () => {
        shown = pathname;
        swap(next);
        e.scroll();
      };
      if (!document.startViewTransition || still.matches) return change();
      clear();
      ride(pathname);
      const transition = document.startViewTransition(() => {
        if (e.signal.aborted) return;
        const from = shown;
        change();
        clear = ride(from);
        const mine = clear;
        transition.finished.finally(() => mine === clear && clear());
        transition.types.add(way(from));
      });
      await transition.updateCallbackDone;
    },
  });
});
