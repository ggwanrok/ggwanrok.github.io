// 화면마다 파일을 나누면 처음 옮겨 갈 때 스크립트를 더 기다리므로 하나로 묶는다.
import './router';
import './home';
import './post';

// 글꼴은 처음 쓰일 때에야 적용된다. 코드가 없는 화면에서도 미리 적용해 두어, 코드가 있는 글로 옮겨 가는 도중에 글자가 바뀌지 않게 한다.
// font.css에서 뒤에 적힌 것이 쓰는 글자만 담은 작은 파일이다. fonts.load()는 큰 파일까지 받는다.
[...document.fonts].findLast((face) => face.family.includes('D2Coding'))?.load();
