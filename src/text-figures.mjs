// ```text 블록에 글자로 적은 흐름, 나무, 대응, 표를 도식과 표로 그린다.
// 블록 전체가 규칙에 맞을 때만 바꾸고, 하나라도 어긋나면 null을 돌려줘서 글자 그대로 둔다.
const ARROW = /\s*(?:→|->|=>|⇒|─+▶)\s*/;
const DRAW = /[│▼▲↓↑├└┌┐┘┬┴┤┼╰╭]/;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const groups = (lines) => {
  const out = [[]];
  for (const l of lines) l.trim() ? out.at(-1).push(l.trim()) : out.at(-1).length && out.push([]);
  return out.filter((g) => g.length);
};

/** 표: 머리글 아래에 ---+--- 줄이 있다 */
function table(lines) {
  const at = lines.findIndex((l) => /^\s*-{2,}[-\s]*([+|][-\s]*)*$/.test(l) && /[+|]/.test(l));
  if (at < 1) return null;
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const head = cells(lines[at - 1]);
  const rows = lines.slice(at + 1).filter((l) => l.trim());
  if (!rows.length || rows.some((r) => cells(r).length !== head.length)) return null;
  return { kind: 'table', caption: lines.slice(0, at - 1).filter((l) => l.trim()).map((l) => l.trim()), head, rows: rows.map(cells) };
}

/** 나무: ├─ └─ 로 가지를 친다 */
function tree(lines) {
  if (!lines.some((l) => /[├└]/.test(l)) || lines.some((l) => /[▼▲↓↑┌┐┘┬┴┤┼]/.test(l))) return null;
  const root = { col: -1, kids: [] };
  let stack = [root];
  const base = Math.min(...lines.filter((l) => l.trim()).map((l) => l.search(/\S/)));
  for (const l of lines) {
    if (/^[\s│|]*$/.test(l)) continue;
    const m = l.match(/^([\s│|]*)[├└][─\-—]*\s*(.*)$/);
    if (!m && (l.search(/\S/) !== base || DRAW.test(l))) return null;
    const node = { col: m ? m[1].length : -0.5, text: m ? m[2].trim() : l.trim(), kids: [] };
    if (!node.text || DRAW.test(node.text)) return null;
    stack = stack.filter((s) => s.col < node.col);
    if (m && stack.length < 2) return null;
    stack.at(-1).kids.push(node);
    stack.push(node);
  }
  return { kind: 'tree', kids: root.kids };
}

/** 실행계획: 들여 쓴 → 가 자식 노드이고, 나머지 줄은 바로 위 노드의 설명이다 */
const PLAN = /^(Seq Scan|Index|Bitmap|Nested Loop|Hash|Merge|Gather|Sort|Materialize|Aggregate|GroupAggregate|Finalize|WindowAgg|Unique|Limit|Append)/;
function plan(lines) {
  const rows = lines.filter((l) => l.trim());
  if (!PLAN.test(rows[0] ?? '') || !rows.some((l) => /^\s+(→|->)/.test(l)) || rows.some((l) => DRAW.test(l))) return null;
  const root = { col: 0, text: rows[0], notes: [], kids: [] };
  let stack = [root];
  for (const l of rows.slice(1)) {
    const m = l.match(/^(\s*)(?:→|->)\s*(.+)$/);
    if (!m) { stack.at(-1).notes.push(l.trim()); continue; }
    const node = { col: m[1].length, text: m[2], notes: [], kids: [] };
    if (!node.col) return null;
    stack = stack.filter((x) => x.col < node.col);
    stack.at(-1).kids.push(node);
    stack.push(node);
  }
  return { kind: 'tree', kids: [root] };
}

/** 세로 흐름: 상자 사이를 │ ▼ ↓ 로 잇는다. 상자 아래 ├─ 는 그 상자의 항목이다 */
function flow(lines) {
  if (!lines.some((l) => /^[\s│|]*([▼↓]|X$)/.test(l))) return null;
  const nodes = [];
  let edge = null;
  let gap = false;
  for (const l of lines) {
    const cur = nodes.at(-1);
    if (!l.trim()) { gap = true; continue; }
    const link = !/[├└]/.test(l) && l.match(/^\s*([│║|▼↓X])(?:\s+(\S.*))?$/);
    if (cur?.path.length > 2 && /^\s*[│|][\s│|]*$/.test(l) && l.trim().length > 1) continue;
    const item = l.match(/^([\s│|]*)[├└][─\-—]*\s*(.+)$/);
    if (link && (link[1] !== 'X' || edge)) {
      if (!cur || (link[2] && DRAW.test(link[2]))) return null;
      edge ??= { label: [], arrow: false };
      if (/[▼↓X]/.test(link[1])) edge.arrow = true;
      if (link[1] === 'X') edge.stop = true;
      if (link[2]) edge.label.push(link[2].trim());
    } else if (item) {
      if (!cur || DRAW.test(item[2]) || edge?.arrow || edge?.label.length) return null;
      const kid = { col: item[1].length, text: item[2].trim(), kids: [] };
      while (cur.path.at(-1).col >= kid.col) cur.path.pop();
      if (cur.path.length === 1 && cur.items.length && cur.items[0].col !== kid.col) return null;
      cur.path.at(-1).kids.push(kid);
      cur.path.push(kid);
      edge = null;
    } else {
      if (DRAW.test(l)) return null;
      if (edge ? !edge.arrow : cur?.items.length) return null;
      if (!cur || edge) {
        const items = [];
        nodes.push({ parts: [[]], items, path: [{ col: -1, kids: items }], label: edge?.label ?? [], stop: edge?.stop });
      }
      else if (gap) cur.parts.push([]);
      nodes.at(-1).parts.at(-1).push(l.trim());
      edge = null;
    }
    gap = false;
  }
  if (nodes.length < 2 || edge) return null;
  // 빈 줄로 나뉜 글: 모든 상자가 그러면 제목과 설명이고, 맨 앞과 맨 뒤에만 있으면 그림의 머리말과 꼬리말이다.
  const split = nodes.map((n) => n.parts.length > 1);
  let before = [];
  let after = [];
  if (nodes.slice(1, -1).some((n) => n.parts.length > 2)) return null;
  if (split.some(Boolean) && split.filter(Boolean).length < nodes.length - 1) {
    if (split.slice(1, -1).some(Boolean)) return null;
    before = nodes[0].parts.splice(0, nodes[0].parts.length - 1).flat();
    after = nodes.at(-1).parts.splice(1).flat();
  }
  return { kind: 'flow', before, after, nodes: nodes.map((n) => {
    const text = [];
    const list = [];
    const all = n.parts.flat();
    all.forEach((l, i) => {
      if (l === '+' && text.length && all[i + 1]) text.push(`${text.pop()} + ${all[i + 1]}`);
      else if (all[i - 1] === '+' && text.at(-1)?.endsWith(`+ ${l}`)) return;
      else if (/^- /.test(l)) list.push({ text: l.slice(2), kids: [] });
      else text.push(l);
    });
    return { text, items: [...list, ...n.items], label: n.label.join(' '), stop: n.stop };
  }) };
}

/** 한 줄짜리 흐름과 대응: A → B → C */
function inline(all) {
  let lines = all.filter((l) => l.trim());
  const named = lines.length > 1 && !ARROW.test(lines[0].trim()) && !DRAW.test(lines[0]);
  const before = named ? [lines[0].trim()] : [];
  if (named) lines = lines.slice(1);
  const rows = lines.map((l) => l.trim().split(ARROW));
  if (rows.some((r) => r.length < 2 || r.some((c) => !c))) return null;
  if (rows.length > 1 && rows.every((r) => r.length === 2)) return { kind: 'map', before, after: [], rows: rows.map(([a, b]) => ({ term: [a], to: [b] })) };
  return rows.length === 1 ? { kind: 'flow', before, after: [], nodes: rows[0].map((t) => ({ text: [t], items: [], label: '' })) } : null;
}

/** 대응: 말 아래에 → 로 시작하는 풀이가 온다. 풀이는 들여 써서 다음 줄로 이을 수 있다 */
const LEAD = /^\s*(→|->|=>|⇒)\s*(?=\S)/;
function map(lines) {
  const joined = [];
  for (const l of lines) {
    if (/^\s+\S/.test(l) && !LEAD.test(l) && LEAD.test(joined.at(-1) ?? '')) joined[joined.length - 1] += ` ${l.trim()}`;
    else joined.push(l);
  }
  const parts = groups(joined).map((g) => {
    const at = g.findIndex((l) => LEAD.test(l));
    return { term: at < 0 ? g : g.slice(0, at), to: at < 0 ? [] : g.slice(at) };
  });
  const rows = [];
  for (const p of parts) {
    if (p.to.some((l) => !LEAD.test(l)) || p.term.some((l) => /[│▼▲├└─]/.test(l))) return null;
    if (p.term.length) rows.push(p);
    else if (rows.length && !rows.at(-1).to.length) rows.at(-1).to = p.to;
    else return null;
  }
  const before = rows.length > 1 && !rows[0].to.length ? rows.shift().term : [];
  const after = rows.length > 1 && !rows.at(-1).to.length ? rows.pop().term : [];
  if (!rows.length || rows.some((r) => !r.to.length)) return null;
  const steps = rows[0].to.map((l) => l.replace(LEAD, ''));
  if (rows.length === 1 && (steps.length > 1 || rows[0].term.length === 1)) return { kind: 'flow', before, after, nodes: [rows[0].term, ...steps.map((t) => [t])].map((text) => ({ text, items: [], label: '' })) };
  return { kind: 'map', before, after, rows: rows.map((r) => ({ term: r.term, to: r.to.map((l) => l.replace(LEAD, '')) })) };
}

/** 한 블록에 이어 적은 흐름 여러 개. 한 줄짜리 말은 머리말이 된다 */
function flows(lines) {
  const parts = groups(lines.map((l) => l || ' ')).map((g) => {
    return flow(g) ?? inline(g) ?? sum(g) ?? (g.length === 1 && !DRAW.test(g[0]) ? { text: g[0] } : null);
  });
  if (parts.some((p) => !p) || parts.filter((p) => p.kind).length < 2) return null;
  return { kind: 'flows', parts };
}

/** 순서표: 모든 줄이 T₁: 처럼 누가 하는지로 시작하거나, r₁(X) c₂ 같은 연산이다 */
function turns(lines) {
  const rows = lines.filter((l) => l.trim()).map((l) => {
    const step = l.trim().match(/^(?:[rwca]|commit|abort)([₁₂₃₄])(?:\(\w+\))?$/);
    return step ? [`T${step[1]}`, step[0]] : l.trim().match(/^(T[₁₂₃₄\d])\s*:\s*(.+)$/)?.slice(1);
  });
  if (rows.length < 2 || rows.some((r) => !r)) return null;
  const who = [...new Set(rows.map((r) => r[0]))].sort();
  return who.length > 1 ? { kind: 'table', caption: [], turns: true, head: who, rows: rows.map(([w, what]) => who.map((x) => (x === w ? what : ''))) } : null;
}

/** 이름과 설명: 두 칸을 빈칸으로 맞춰 적는다 */
function pairs(lines) {
  const rows = lines.filter((l) => l.trim()).map((l) => l.match(/^(\S+(?: \S+)*)( {2,})(\S+(?: \S+)*)$/));
  if (rows.length < 2 || rows.some((m) => !m || DRAW.test(m[0]) || /[─|]/.test(m[0]) || m[3][0] === ':')) return null;
  return { kind: 'map', before: [], after: [], rows: rows.map((m) => ({ term: [m[1]], to: [m[3]] })) };
}

/** 계산식: 이름 = 식. 식은 다음 줄로 이어 적을 수 있다 */
function formula(lines) {
  const [first, ...rest] = lines.filter((l) => l.trim()).map((l) => l.trim());
  const text = [first, ...rest].join(' ');
  if (!/ = /.test(text) || /[:;{}|→]|[<>]=/.test(text) || rest.some((l) => !/^[=+/] ?\S/.test(l))) return null;
  return rest.length || /[×√Σ]/.test(text) || / [-+/] /.test(text) || /^[가-힣][가-힣 ]* = /.test(text) ? { kind: 'formula', text } : null;
}

/** 식: A + B = C 를 한 줄씩 적는다 */
function sum(lines) {
  const nodes = [];
  let op = null;
  let gap = false;
  for (const l of lines.map((x) => x.trim())) {
    if (!l) { gap = true; continue; }
    if (/^([=+×÷≠≈\-−<>~↕↔⊂]|vs\.?)$/i.test(l)) {
      if (!nodes.length || op) return null;
      op = l;
    } else if (nodes.length && !op) {
      if (gap) return null;
      nodes.at(-1).text.push(l);
    }
    else { nodes.push({ text: [l], items: [], label: '', op }); op = null; }
    gap = false;
  }
  return nodes.length > 1 && !op ? { kind: 'flow', before: [], after: [], nodes } : null;
}

export function parse(value) {
  // 첫 줄이 '# 이름'이면 그림 이름이다
  const named = value.match(/^\s*# (.+)\n([\s\S]*)$/);
  if (named) {
    const found = parse(named[2]);
    return found?.before ? { ...found, before: [named[1].trim(), ...found.before] } : null;
  }
  const lines = value.replace(/\t/g, '    ').split('\n').map((l) => l.trimEnd());
  for (const read of [table, turns, tree, plan, flow, inline, map, sum, flows, pairs, formula]) {
    const found = read(lines);
    if (found) return found;
  }
  return null;
}

const cap = (lines) => (lines.length ? `<figcaption>${lines.map(esc).join('<br>')}</figcaption>` : '');
const note = (lines) => (lines.length ? `<p class="figure-name">${lines.map(esc).join('<br>')}</p>` : '');
const branch = (kids) => `<ul>${kids.map((k) => `<li><span>${esc(k.text)}</span>${(k.notes ?? []).map((t) => `<small>${esc(t)}</small>`).join('')}${k.kids.length ? branch(k.kids) : ''}</li>`).join('')}</ul>`;
const draw = {
  table: ({ caption, head, rows, turns }) =>
    `${note(caption)}<table${turns ? ' class="turns"' : ''}><thead><tr>${head.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`,
  tree: ({ kids }) => `<div class="tree">${branch(kids)}</div>`,
  map: ({ before, after, rows }) =>
    `${note(before)}<dl class="map">${rows.map((r) => `<div><dt>${r.term.map(esc).join('<br>')}</dt><dd${r.to.length > 1 ? ' class="many"' : ''}>${r.to.map((t) => `<span>${esc(t)}</span>`).join('')}</dd></div>`).join('')}</dl>${note(after)}`,
  flow: ({ before, after, nodes }) =>
    `<figure class="flow">${cap(before)}<ol>${nodes
      .map((n, i) => {
        const [title, ...rest] = n.text;
        const to = i ? `<span class="${n.op ? 'op' : n.stop ? 'to stop' : 'to'}">${esc(n.op ?? n.label)}</span>` : '';
        const items = n.items.length ? branch(n.items) : '';
        return `<li>${to}<div>${title ? `<b>${esc(title)}</b>` : ''}${rest.map((t) => `<span>${esc(t)}</span>`).join('')}${items}</div></li>`;
      })
      .join('')}</ol>${cap(after)}</figure>`,
  formula: ({ text }) => `<p class="formula">${esc(text)}</p>`,
  flows: ({ parts }) => parts.map((p) => (p.kind ? draw[p.kind](p) : note([p.text]))).join(''),
};

/** remark 플러그인 */
export const textFigures = () => (tree) => {
  const walk = (node) => node.children?.forEach((child, i) => {
    if (child.type !== 'code' || (child.lang && child.lang !== 'text')) return walk(child);
    const found = parse(child.value);
    if (found) node.children[i] = { type: 'html', value: draw[found.kind](found) };
  });
  walk(tree);
};

// 확인: node src/text-figures.mjs
if (process.argv[1]?.endsWith('text-figures.mjs')) {
  const { strictEqual: eq } = await import('node:assert');
  const kind = (s) => parse(s)?.kind ?? null;
  eq(kind('A\n   │\n   ▼\nB'), 'flow');
  eq(parse('A\n   │\n   │ flush\n   ▼\nB').nodes[1].label, 'flush');
  eq(parse('A\n ├─ x\n └─ y\n │\n ▼\nB').nodes[0].items.length, 2);
  eq(kind('A → B → C'), 'flow');
  eq(kind('A\n→ 가\n\nB\n→ 나'), 'map');
  eq(kind('a → 1\nb → 2'), 'map');
  eq(kind('R\n├─ a\n│  └─ b\n└─ c'), 'tree');
  eq(kind('id | name\n---+---\n1  | A'), 'table');
  eq(kind('A\n=\nB\n+\nC'), 'flow');
  eq(kind('A        B\n│        │\n▼        ▼\nC        D'), null); // 두 줄기는 손으로 그린다
  eq(kind('A\n↓\nB\n\nC\n↓\nD'), 'flows');
  eq(parse('A\n→ 가\n   나\n\nB\n→ 다').rows[0].to[0], '가 나');
  eq(parse('제목\n\nA\n→ 가').before[0], '제목');
  eq(parse('T₁: 읽음\nT₂: 씀').head.length, 2);
  eq(parse('A\n ├─ x\n │  └─ y\n ├─ z\n │\n ▼\nB').nodes[0].items[0].kids[0].text, 'y');
  eq(parse('A\n│\nX\nB').nodes[1].stop, true);
  eq(parse('이름\n1 → a\n2 → b').before[0], '이름');
  eq(parse('r₁(X)\nw₂(X)').head.length, 2);
  eq(kind('r₁(X)\nw₁(X)'), null);
  eq(kind('app        운영\nanalytics  분석'), 'map');
  eq(kind('정밀도\n= TP / (TP + FP)'), 'formula');
  eq(kind('stock = 10\nversion = 3'), null);
  eq(kind('salary >= 5000'), null);
  eq(kind('외부 1행\n반복\n×\n내부 1회'), 'flow');
  eq(kind('A\n↔\nB\n\nC\n↔\nD'), 'flows');
  eq(parse('Hash Join\n  Hash Cond: a\n  → Seq Scan on e\n  → Hash\n       → Seq Scan on d').kids[0].kids[1].kids[0].text, 'Seq Scan on d');
  eq(kind('Append\n→ 하나\n→ 둘'), 'flow');
  eq(kind('말\n→ 하나\n→ 둘'), 'flow');
  eq(parse('A\n+\nB\n│\n▼\nC').nodes[0].text[0], 'A + B');
  eq(parse('A\n│\n▼\n- b\n- c').nodes[1].items.length, 2);
  eq(kind('자바\n\nA\n│\n▼\nB\n\n스프링\n\nC\n│\n▼\nD'), 'flows');
  eq(kind('A\n→ 가'), 'flow');
  eq(parse('# 이름\nA\n│\n▼\nB').before[0], '이름');
  eq(kind('그냥 글\n두 줄'), null);
  console.log('ok');
}
