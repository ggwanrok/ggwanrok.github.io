import { getCollection } from 'astro:content';
import { series } from './series';

const all = await getCollection('posts');

// 시리즈 안에서 읽는 순서. series.ts에 order가 없으면 날짜순이다.
export const inSeries = (id: keyof typeof series) => {
  const { order = [] }: { order?: string[] } = series[id];
  return all
    .filter((p) => p.data.series === id)
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id) || +a.data.date - +b.data.date);
};

// 번호가 따로 붙는 목록에서는 "Kubernetes Resource 관리 5 - " 같은 되풀이되는 앞말을 뺀다.
export const shortTitle = (title: string) => title.replace(/^.+ \d+ - /, '');

export const formatDate = (d: Date) =>
  d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).replaceAll('-', '.');

// 최신 글이 먼저. 같은 날 쓴 글은 시리즈의 뒤 편이 먼저 나온다.
const readingOrder = Object.keys(series).flatMap((id) => inSeries(id as keyof typeof series).map((p) => p.id));
export const posts = all.sort(
  (a, b) =>
    formatDate(b.data.date).localeCompare(formatDate(a.data.date)) ||
    readingOrder.indexOf(b.id) - readingOrder.indexOf(a.id),
);
