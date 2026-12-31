import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { posts } from '../posts';
import { series } from '../series';

export const GET: APIRoute = ({ site }) =>
  rss({
    title: '문관록 기술 블로그',
    description: '백엔드와 클라우드를 공부하고, 서비스를 만들며 겪은 문제를 적습니다.',
    site: site!,
    customData: '<language>ko</language>',
    items: posts.map(({ id, data }) => ({
      title: data.title,
      description: data.description,
      pubDate: data.date,
      categories: [series[data.series].name],
      link: `/posts/${id}/`,
    })),
  });
