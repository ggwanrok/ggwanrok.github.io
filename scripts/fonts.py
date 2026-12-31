"""글꼴마다 지금 쓰는 글자만 뽑아 먼저 받을 작은 파일을 만든다. 모두 SIL OFL 1.1이다.
제목은 LINE Seed KR Bold다. 본문은 Pretendard 1.3.9에서 자주 쓰는 한글 2,350자와 굵기 400~700만, 코드는 D2Coding 1.4에서
영문과 한글 2,350자만 남긴 것이다.
여기 없는 글자가 새 글에 나오면 브라우저가 큰 파일을 받으므로, 글을 여러 편 더한 뒤에만 다시 돌리면 된다.

uvx --with brotli --from fonttools python scripts/fonts.py
"""
import re
from pathlib import Path
from fontTools import subset

root = Path(__file__).parent.parent / 'src'
fonts = root / 'styles/fonts'
posts = [p.read_text() for p in (root / 'content/posts').glob('*.md')]
# 빌드는 곧은따옴표와 점 세 개를 둥근 모양으로 바꿔 넣는다.
common = (root / 'series.ts').read_text() + '“”‘’–—…'

titles = common + '문관록 기술 블로그 목차 이전 글 다음 글' + ''.join(
    line for post in posts for line in re.findall(r'^(?:title:|#{2,6} ).*$', post, re.M))
# 본문 글꼴로 보이는 글자는 도식, 화면 틀, 스타일의 content에도 있다.
parts = [*(root / 'content/posts/images').glob('*.svg'), *root.rglob('*.astro'), root / 'text-figures.mjs', root / 'styles/global.css']
body = common + ''.join(posts) + ''.join(p.read_text() for p in parts)
code = ''.join(block for post in posts for block in re.findall(r'```.*?```|`[^`\n]+`', post, re.S))

css = '/* scripts/fonts.py가 만든 파일이다. 직접 고치지 않는다. */\n'
for family, weight, full, used, text, features in [
    ('LINE Seed KR', '700', 'line-seed-kr-bold', 'line-seed-kr-used', titles, ['*']),
    ('Pretendard', '400 700', 'pretendard', 'pretendard-used', body, [*subset.Options().layout_features, 'tnum']),
    ('D2Coding', '400', 'd2coding', 'd2coding-used', code, ['*']),
]:
    options = subset.Options(flavor='woff2', layout_features=features, name_IDs=['*'])
    font = subset.load_font(str(fonts / f'{full}.woff2'), options)
    wanted = {ord(c) for c in text if c >= ' '} | set(range(0x20, 0x7F))
    chars = wanted & set(font.getBestCmap())
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=chars)
    subsetter.subset(font)
    subset.save_font(font, str(fonts / f'{used}.woff2'), options)
    # 글꼴에 아예 없는 글자 때문에 큰 파일을 받지 않게, 그 글자는 큰 파일의 범위에서 뺀다.
    edges = [-1, *sorted(wanted - chars), 0x110000]
    rest = ', '.join(f'U+{a + 1:X}-{b - 1:X}' for a, b in zip(edges, edges[1:]) if b - a > 1)
    few = 'U+20-7E, ' + ', '.join(f'U+{c:X}' for c in sorted(chars) if c > 0x7E)
    for name, codes in [(full, rest), (used, few)]:
        css += (f"@font-face {{ font-family: '{family}'; font-weight: {weight}; font-display: swap; "
                f"src: url('./fonts/{name}.woff2') format('woff2');\n  unicode-range: {codes}; }}\n")
    print(family, len(chars), '자')

(root / 'styles/font.css').write_text(css)
