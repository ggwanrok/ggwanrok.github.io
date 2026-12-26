import { getCollection } from 'astro:content';

// 최신 글이 먼저
export const posts = (await getCollection('posts')).sort((a, b) => +b.data.date - +a.data.date);

export const formatDate = (d: Date) =>
  d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).replaceAll('-', '.');
