"""제목 글꼴(LINE Seed KR Bold, SIL OFL 1.1)에서 지금 제목에 쓰는 글자만 뽑아 먼저 받을 작은 파일을 만든다.
여기 없는 글자가 새 제목에 나오면 브라우저가 전체 파일을 받으므로, 글을 여러 편 더한 뒤에만 다시 돌리면 된다.

uvx --with brotli --from fonttools python scripts/heading-font.py
"""
import re
from pathlib import Path
from fontTools import subset

root = Path(__file__).parent.parent / 'src'
full = root / 'styles/fonts/line-seed-kr-bold.woff2'

text = (root / 'series.ts').read_text() + '문관록 기술 블로그 목차 이전 글 다음 글'
for post in (root / 'content/posts').glob('*.md'):
    text += ''.join(re.findall(r'^(?:title:|#{2,6} ).*$', post.read_text(), re.M))
used = {ord(c) for c in text} | set(range(0x20, 0x7F))

options = subset.Options(flavor='woff2', layout_features=['*'], name_IDs=['*'])
font = subset.load_font(str(full), options)
used &= set(font.getBestCmap())
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=used)
subsetter.subset(font)
subset.save_font(font, str(full.with_name('line-seed-kr-used.woff2')), options)

(root / 'styles/font.css').write_text(f"""/* scripts/heading-font.py가 만든 파일이다. 직접 고치지 않는다. */
@font-face {{ font-family: 'LINE Seed KR'; font-weight: 700; font-display: swap; src: url('./fonts/{full.name}') format('woff2'); }}
@font-face {{ font-family: 'LINE Seed KR'; font-weight: 700; font-display: swap; src: url('./fonts/line-seed-kr-used.woff2') format('woff2');
  unicode-range: U+20-7E, {', '.join(f'U+{c:X}' for c in sorted(used) if c > 0x7E)}; }}
""")
print(len(used), '자')
