import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import remarkBreaks from 'remark-breaks';
import remarkCjkFriendly from 'remark-cjk-friendly';
import { textFigures } from './src/text-figures.mjs';

// 도식(.svg)은 본문 글꼴로 보이도록 그림 파일 대신 HTML 안에 바로 넣는다.
const inlineSvg = () => (tree, file) => {
  const walk = (node) => node.children?.forEach((child, i) => {
    const [image] = child.type === 'paragraph' && child.children.length === 1 ? child.children : [];
    if (image?.type !== 'image' || !image.url.endsWith('.svg')) return walk(child);
    const svg = readFileSync(resolve(dirname(file.path), image.url), 'utf8');
    const width = svg.match(/width="(\d+)"/)[1];
    node.children[i] = { type: 'html', value: `<figure class="diagram" style="--w:${Math.min(width, 540)}px">${svg.trim()}</figure>` };
  });
  walk(tree);
};

export default defineConfig({
  site: 'https://ggwanrok.github.io',
  devToolbar: { enabled: false },
  integrations: [sitemap()],
  // 다른 글로 합친 글의 옛 주소
  redirects: {
    '/posts/cicd-1-environment': '/posts/cicd-3-github-actions/',
    '/posts/cicd-2-dockerfile': '/posts/cicd-4-ec2/',
    '/posts/cicd-5-github': '/posts/cicd-3-github-actions/',
    '/posts/cicd-6-deploy-flow': '/posts/cicd-3-github-actions/',
    '/posts/cicd-7-summary': '/posts/cicd-3-github-actions/',
    '/posts/rag-basics': '/posts/rag-pipeline/',
    '/posts/modular-rag': '/posts/self-corrective-agentic-rag/',
    '/posts/container-platform-msa-deploy': '/posts/container-platform-hands-on/',
  },
  markdown: {
    processor: unified({ remarkPlugins: [inlineSvg, textFigures, remarkBreaks, remarkCjkFriendly] }),
    shikiConfig: { theme: 'github-light', langAlias: { pseudo: 'text', env: 'dotenv' } },
  },
});
