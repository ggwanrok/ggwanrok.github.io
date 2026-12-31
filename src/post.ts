// 글 화면
import { load, onPage } from './router';

onPage((signal) => {
  if (!document.querySelector('.prose')) return;
  // 이전 글과 다음 글은 바로, 나머지 역은 마우스가 노선에 다가올 때 받아 둔다. 누른 뒤에 기다리지 않게 한다.
  const fetchAll = (links: string) => document.querySelectorAll<HTMLAnchorElement>(links).forEach((a) => load(a.pathname));
  fetchAll('.around a');
  document.querySelector('.sign')?.addEventListener('pointerenter', () => fetchAll('.track a:not([aria-current])'), { once: true });

  // 화면 아래에 있는 그림과 글 끝의 노선은 숨겨 두었다가, 읽어 내려가다 만나면 한 번 떠오르게 한다.
  const meet = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting, boundingClientRect: { top } } of entries) {
      if (isIntersecting) meet.unobserve(target);
      target.classList.toggle('wait', !isIntersecting && (top > innerHeight || target.classList.contains('wait')));
    }
  }, { rootMargin: '0px 0px -60px' });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    document.querySelectorAll('.prose > :is(.diagram, .flow, .map, .tree, :has(> img)), .around').forEach((el) => meet.observe(el));
  signal.addEventListener('abort', () => meet.disconnect());

  // 댓글창은 글 끝에 가까워졌을 때 받는다. 글을 옮겨 갈 때마다 새로 실행해야 그 글의 댓글이 나온다.
  const comments = document.querySelector<HTMLElement>('.giscus');
  if (comments) {
    const near = new IntersectionObserver(([{ isIntersecting }]) => {
      if (!isIntersecting) return;
      near.disconnect();
      const script = document.createElement('script');
      script.src = 'https://giscus.app/client.js';
      script.crossOrigin = 'anonymous';
      Object.assign(script.dataset, { ...comments.dataset });
      comments.after(script);
    }, { rootMargin: '0px 0px 600px' });
    near.observe(comments);
    signal.addEventListener('abort', () => near.disconnect());
  }

  // 지금 읽는 절을 목차에서 표시한다.
  const links = [...document.querySelectorAll<HTMLAnchorElement>('.toc nav a')];
  const heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))!);
  const toc = document.querySelector<HTMLElement>('.toc');
  let now = -1;
  const mark = () => {
    // 글 끝에 가까워지면 기준선을 화면 아래로 내려, 짧은 마지막 절도 차례로 표시된다.
    const left = document.documentElement.scrollHeight - innerHeight - scrollY;
    const line = Math.max(140, innerHeight - left);
    const at = heads.findLastIndex((h) => h.getBoundingClientRect().top < line);
    if (at === now) return;
    links[now]?.removeAttribute('aria-current');
    links[(now = at)]?.setAttribute('aria-current', 'true');
    if (at < 0) return;
    links[at].parentElement!.style.setProperty('--y', `${links[at].offsetTop}px`);
    toc!.scrollTop = links[at].offsetTop - toc!.clientHeight / 2;
  };
  if (links.length) (addEventListener('scroll', mark, { passive: true, signal }), mark());

  // 목차를 누르면 그 절까지 미끄러져 간다. 브라우저의 부드러운 이동은 먼 절까지 2초가 걸려 직접 움직인다.
  let ride = 0;
  const stop = () => cancelAnimationFrame(ride);
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown', 'popstate']) addEventListener(type, stop, { passive: true, signal });
  toc?.addEventListener('click', (e) => {
    const at = links.indexOf((e.target as Element).closest('a')!);
    if (at < 0 || e.metaKey || e.ctrlKey || e.shiftKey || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    e.preventDefault();
    stop();
    if (links[at].hash !== location.hash) history.pushState(null, '', links[at].hash);
    const head = heads[at];
    // 키보드로 눌렀다면 다음 Tab이 그 절부터 이어진다.
    head.tabIndex = -1;
    head.focus({ preventScroll: true });
    const root = document.documentElement;
    const gap = parseFloat(getComputedStyle(root).scrollPaddingTop);
    // 가는 동안 그림이 늦게 떠서 자리가 밀려도 맞도록 매번 다시 잰다.
    const goal = () => Math.min(scrollY + head.getBoundingClientRect().top - gap, root.scrollHeight - innerHeight);
    const [from, begin] = [scrollY, performance.now()];
    const time = Math.min(900, 420 + Math.sqrt(Math.abs(goal() - from)) * 6);
    const step = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - begin) / time));
      const eased = p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2;
      scrollTo(0, from + (goal() - from) * eased);
      if (p < 1) ride = requestAnimationFrame(step);
    };
    ride = requestAnimationFrame(step);
  });
});
