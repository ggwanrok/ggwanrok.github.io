// 블로그 안에서 옮겨 갈 때 문서를 새로 열지 않고 내용만 바꾼다.
// 새 문서를 열면 글꼴과 스타일, 브라우저 확장 프로그램까지 다시 준비하느라 움직이는 도중에 끊긴다.
// Navigation API가 없는 브라우저에서는 평소처럼 문서를 새로 연다.
import { arrive, leave, seen, still } from './motion';

const { navigation } = window;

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

// 떠날 때 덩어리마다 높이를 적어 두고, 뒤로 가기로 돌아오면 화면 밖은 그 높이만큼 비워 둔다. 자리가 그대로라 읽던 곳이 나온다.
// 댓글창은 늦게 뜨므로 그 높이도 적어 둔다.
const heights = new Map<string, { width: number; list: number[]; comments: number }>();
const comments = () => document.querySelector<HTMLElement>('.giscus');
const hold = () => {
  const { width, list, comments: height } = heights.get(shown) ?? {};
  const all = blocks();
  if (width !== innerWidth || list?.length !== all.length) return;
  if (height) comments()!.style.minHeight = `${height}px`;
  all.forEach((el, i) => {
    el.classList.add('later');
    el.style.height = `${list[i]}px`;
  });
};
const measure = () => {
  if (document.querySelector('.later')) return;
  heights.set(shown, { width: innerWidth, list: blocks().map((el) => el.getBoundingClientRect().height), comments: comments()?.offsetHeight ?? 0 });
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
  // 옮겨 온 script는 실행되지 않으므로 새로 만들어 넣는다. 이 파일처럼 밖에 있는 것은 이미 돌고 있다.
  for (const old of document.body.querySelectorAll('script:not([src])')) {
    const script = document.createElement('script');
    script.text = (old as HTMLScriptElement).text;
    old.replaceWith(script);
  }
  wait?.();
  starts.forEach((start) => start(stay.signal));
};

let shown = location.pathname;

navigation?.addEventListener('navigate', (e) => {
  const { pathname, hash } = new URL(e.destination.url);
  if (!e.canIntercept || e.navigationType === 'reload' || e.downloadRequest !== null || e.formData) return;
  if (pathname === shown && pathname === location.pathname) {
    // 지금 보고 있는 글을 또 누르면 다시 열지 않고 맨 위로만 간다.
    if (!e.destination.sameDocument) e.intercept({ async handler() {} });
    return;
  }
  e.intercept({
    scroll: 'manual',
    async handler() {
      // 글을 다 받기 전이라도 누르는 즉시 옛 화면이 비키기 시작한다.
      const page = load(pathname).catch(() => '');
      measure();
      const leaving = still.matches ? undefined : leave(pathname);
      const [html] = await Promise.all([page, leaving?.gone]);
      if (e.signal.aborted) return;
      const next = new DOMParser().parseFromString(html, 'text/html');
      // 없는 글이거나 연결이 끊겼으면 브라우저가 직접 열어 알려 주게 한다.
      if (!next.getElementById('route')) return location.reload();
      // 읽던 자리나 특정 절로 갈 때는 글의 정확한 높이가 필요하다.
      const top = e.navigationType !== 'traverse' && !hash;
      const from = shown;
      shown = pathname;
      swap(next, !leaving ? undefined : top ? later : e.navigationType === 'traverse' ? hold : undefined);
      e.scroll();
      if (!top) show(blocks().filter(seen));
      if (!leaving) return;
      const { signal } = stay;
      arrive(leaving, from).then(() => signal.aborted || draw());
    },
  });
});
