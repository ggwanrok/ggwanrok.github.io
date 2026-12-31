// 화면을 옮길 때의 움직임이다. 홈에서 노선을 펼칠 때처럼 실제 요소를 움직인다.
// 옛 화면이 다 비킨 뒤에 새 화면이 들어오므로 두 화면이 겹치지 않고, 움직이는 도중에도 다른 글을 누를 수 있다.
export const still = matchMedia('(prefers-reduced-motion: reduce)');
export const seen = (el: Element) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };

const all = <T extends HTMLElement = HTMLElement>(query: string) => [...document.querySelectorAll<T>(query)];
const links = (query: string, path: string) => all<HTMLAnchorElement>(query).filter((a) => a.pathname === path).map((a) => a.querySelector('i')!);
const glide = () => getComputedStyle(document.documentElement).getPropertyValue('--glide');
// 비키고 들어오는 덩어리다. 화면에 보이는 것만 움직인다.
const parts = () => all('.search, .area h2, .rail .line-name, .rail .stops, .sign h1, .sign time, .toc, .prose > :not(.later), .around, .giscus, .site-footer').filter(seen);

// 역에서 역으로 가는 점. body를 바꿔도 끊기지 않게 body 밖에 띄운다.
type Spot = { x: number; y: number; size: number };
const spot = (el: Element): Spot => { const { left: x, top: y, width: size } = el.getBoundingClientRect(); return { x, y, size }; };
const at = ({ x, y, size }: Spot) => `translate(${x}px, ${y}px) scale(${size / 24})`;
let dot: HTMLElement | undefined;
let land = () => {};
// 도중에 다른 글을 누르면 하나 는다. 앞서 떠난 움직임이 나중 것을 끝내지 않게 한다.
let trip = 0;

const lift = (from: HTMLElement) => {
  dot = document.createElement('i');
  dot.className = 'dot';
  dot.style.setProperty('--ink', getComputedStyle(from).getPropertyValue('--ink'));
  dot.style.transform = at(spot(from));
  // 지금 글의 역은 검고, 다른 역은 노선 색 고리다.
  dot.append(document.createElement('b'));
  (dot.firstChild as HTMLElement).style.opacity = from.matches('.here') ? '1' : '0';
  from.classList.replace('here', 'vacant');
  document.documentElement.append(dot);
};
const fly = (to: Spot, duration = 520, easing = glide()) => {
  const flight = dot!.animate([{ transform: at(spot(dot!)) }, { transform: at(to) }], { duration, easing, fill: 'forwards' });
  return flight.finished;
};
// 여행을 마치면 점을 치우고, 그 자리의 역을 지금 역으로 칠한다.
const settle = () => {
  land();
  land = () => {};
  dot?.remove();
  dot = undefined;
};

const away = { duration: 110, easing: 'ease-in', fill: 'forwards' } as const;

export const leave = (path: string) => {
  const track = links('.track a', path)[0];
  const here = document.querySelector<HTMLElement>('.here');
  const rail = links('.rail a', path)[0]?.closest('.rail');
  const name = document.querySelector<HTMLElement>(rail ? `.rail[id="${rail.id}"] .line-name` : '.sign .line-name');
  const line = rail?.id ?? (name as HTMLAnchorElement | null)?.hash.slice(1);

  // 날아가던 중이면 그 자리에서 이어 간다.
  trip++;
  land = () => {};
  const from = links('.rail a, .around a', path).find(seen) ?? (here && seen(here) ? here : undefined);
  if (!dot && from) lift(from);
  // 같은 노선의 글이면 갈 곳을 이미 안다. 글을 기다리지 않고 바로 떠난다.
  let ahead: Spot | undefined;
  if (dot && track && seen(track)) {
    const { x, y, size } = spot(track);
    ahead = { x: x - size * 0.175, y: y - size * 0.175, size: size * 1.35 };
    fly(ahead).catch(() => {});
  }

  // 노선 이름은 다음 화면에서도 쓰이면 남겨 둔다.
  const stay = track || path === '/' || rail;
  const going = parts().filter((el) => el !== name);
  if (!track) going.push(...all('.track'));
  if (!stay && name) going.push(name);
  const gone = going.map((el) => el.animate([{}, { opacity: 0 }], away).finished);
  // 홈의 노선 이름은 글로 이어지지만 옆의 꺾쇠는 글에 없다.
  if (rail && name) gone.push(name.firstElementChild!.animate([{}, { opacity: 0 }], { ...away, pseudoElement: '::after' }).finished);
  return { ahead, line, name: name?.querySelector('.pull')?.getBoundingClientRect(), same: !!track, gone: Promise.allSettled(gone) };
};

export const arrive = ({ ahead, line, name: was, same }: ReturnType<typeof leave>, from: string) => {
  const here = document.querySelector<HTMLElement>('.here');
  const end = here ?? links('.rail a', from)[0];
  const moves: Promise<unknown>[] = [];

  if (dot && end && seen(end)) {
    const to = spot(end);
    // 점이 오는 동안 그 자리는 빈 역이다.
    here?.classList.replace('here', 'vacant');
    land = () => here?.classList.replace('vacant', 'here');
    (dot.firstChild as HTMLElement).animate([{}, { opacity: here ? 1 : 0 }], { duration: 260, fill: 'forwards' });
    // 제목이 두 줄로 바뀌면 노선의 높이도 달라진다. 그만큼만 고쳐 간다.
    const off = !ahead || Math.abs(ahead.x - to.x) + Math.abs(ahead.y - to.y) > 1;
    const flight = off ? fly(to, ahead ? 380 : 520, ahead ? 'cubic-bezier(0.2, 0.6, 0.2, 1)' : undefined) : dot.getAnimations().at(-1)!.finished;
    const mine = trip;
    moves.push(flight.catch(() => {}).then(() => mine === trip && settle()));
  } else settle();

  // 노선 이름은 홈과 글에서 자리와 크기가 다르다. 있던 자리에서 새 자리로 옮긴다.
  const name = document.querySelector<HTMLElement>(`.sign .line-name[href="/#${line}"], .rail[id="${line}"] .line-name`);
  const coming = parts();
  if (!same && was && name && seen(name)) {
    const now = name.querySelector('.pull')!.getBoundingClientRect();
    const { left, top } = name.getBoundingClientRect();
    const start = `translate(${was.left - now.left}px, ${was.top - now.top}px) scale(${was.height / now.height})`;
    name.style.transformOrigin = `${now.left - left}px ${now.top - top}px`;
    moves.push(name.animate([{ transform: start }, { transform: 'none' }], { duration: 520, easing: glide() }).finished);
    if (coming.includes(name)) coming.splice(coming.indexOf(name), 1);
    // 홈에서는 이름이 갈래 제목 자리를 지나간다. 지나간 뒤에 갈래 제목이 나타나게 뒤로 미룬다.
    const title = coming.indexOf(name.closest('.area')?.querySelector('h2')!);
    if (title >= 0) coming.splice(9, 0, ...coming.splice(title, 1));
  } else if (!same) coming.unshift(...all('.sign .line-name'));
  if (!same) document.querySelector('.track')?.classList.add('draw');
  coming.forEach((el, n) => moves.push(el.animate([{ opacity: 0, translate: '0 10px' }, {}], { duration: 340, delay: 18 * Math.min(n, 12), easing: 'ease-out', fill: 'backwards' }).finished));
  return Promise.allSettled(moves);
};

// 움직이는 동안 바로 읽어 내려가면, 화면에 붙어 있던 점이 따로 놀지 않게 자리에 앉힌다.
for (const type of ['wheel', 'touchmove']) addEventListener(type, () => dot && settle(), { passive: true });
