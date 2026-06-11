/* node test.js — 엔진 무결성 테스트 */
const J = require('./engine.js');

let failed = 0;
function eq(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) { failed++; console.error(`FAIL ${name}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`); }
  else console.log(`ok   ${name}`);
}
function ok(name, cond) {
  if (!cond) { failed++; console.error(`FAIL ${name}`); }
  else console.log(`ok   ${name}`);
}

// --- 초기 포진 합법수 ---
let st = J.initialState();
eq('초기 초 합법수 31개', J.legalMoves(st).length, 31);
eq('초기 포 이동 불가', J.legalMovesFrom(st, 1, 7).length, 0);
eq('초기 좌마 2수', J.legalMovesFrom(st, 1, 9).length, 2);
eq('초기 좌상 0수', J.legalMovesFrom(st, 2, 9).length, 0);
eq('초기 궁 6수', J.legalMovesFrom(st, 4, 8).length, 6);
J.passTurn(st);
eq('초기 한 합법수 31개', J.legalMoves(st).length, 31);

// --- 외통 판정: 한궁 (4,1), 초차 3열/4열/5열 ---
function emptyBoard() { return new Array(90).fill(null); }
function put(b, x, y, t, s) { b[y * 9 + x] = { t, s }; }
{
  const b = emptyBoard();
  put(b, 4, 1, 'G', 'h');
  put(b, 4, 8, 'G', 'c');
  put(b, 3, 5, 'R', 'c'); put(b, 4, 5, 'R', 'c'); put(b, 5, 5, 'R', 'c');
  const s2 = { b, turn: 'h' };
  const gs = J.gameStatus(s2);
  ok('3차 외통: 장군', gs.check === true);
  ok('3차 외통: 게임 종료', gs.over === true);
  eq('3차 외통: 승자 초', gs.winner, 'c');
}

// --- 궁 마주보기 금지 ---
{
  const b = emptyBoard();
  put(b, 4, 1, 'G', 'h');
  put(b, 4, 8, 'G', 'c');
  put(b, 4, 4, 'P', 'h'); // 가운데 한 병이 가림
  const s3 = { b, turn: 'h' };
  const pm = J.legalMovesFrom(s3, 4, 4).map(t => t.join(','));
  ok('병 전진(가림 유지) 허용', pm.includes('4,5'));
  ok('병 좌이동(마주보기) 금지', !pm.includes('3,4'));
  ok('병 우이동(마주보기) 금지', !pm.includes('5,4'));
}

// --- 포 궁성 대각 점프 ---
{
  const b = emptyBoard();
  put(b, 4, 1, 'G', 'h');
  put(b, 4, 8, 'G', 'c'); // 중앙
  put(b, 3, 7, 'C', 'c'); // 궁성 모서리의 포
  put(b, 4, 4, 'P', 'h'); // 4열 가림막 (궁 마주보기 방지)
  const s4 = { b, turn: 'c' };
  const pm = J.legalMovesFrom(s4, 3, 7).map(t => t.join(','));
  ok('포 궁성 대각 점프(중앙 궁 넘어 5,9)', pm.includes('5,9'));
}

// --- 졸 궁성 대각 전진 ---
{
  const b = emptyBoard();
  put(b, 4, 1, 'G', 'h');
  put(b, 4, 8, 'G', 'c');
  put(b, 4, 5, 'P', 'h'); // 4열 가림막 (궁 마주보기 방지)
  put(b, 3, 2, 'P', 'c'); // 한 궁성 모서리의 초 졸
  const s5 = { b, turn: 'c' };
  const pm = J.legalMovesFrom(s5, 3, 2).map(t => t.join(','));
  ok('졸 궁성 대각 전진 (3,2)→(4,1) 궁 잡기', pm.includes('4,1'));
}

// --- 랜덤 대국: make/undo 무결성 + 크래시 없음 ---
{
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  st = J.initialState();
  let plies = 0, ended = false;
  for (; plies < 300; plies++) {
    const before = JSON.stringify(st.b);
    const moves = J.legalMoves(st);
    if (JSON.stringify(st.b) !== before) { failed++; console.error('FAIL legalMoves가 보드를 변형함'); break; }
    if (moves.length === 0) {
      if (J.inCheck(st, st.turn)) { ended = true; break; } // 외통
      J.passTurn(st); continue;
    }
    const m = moves[Math.floor(rnd() * moves.length)];
    J.applyMove(st, m.from, m.to);
  }
  console.log(`ok   랜덤 대국 ${plies}수 진행${ended ? ' (외통 종료)' : ''}, 크래시 없음`);
}

// --- AI: 초기 국면 추천 3수 ---
{
  st = J.initialState();
  const t0 = Date.now();
  const res = J.topMoves(st, 3, 1500);
  const dt = Date.now() - t0;
  ok(`AI 추천 3수 반환 (depth ${res.depth}, ${dt}ms)`, res.moves.length === 3 && res.depth >= 2);
}

// --- AI: 공짜 차 잡기 ---
{
  const b = emptyBoard();
  put(b, 3, 1, 'G', 'h'); // 열을 다르게 두어 마주보기 변수 제거
  put(b, 5, 8, 'G', 'c');
  put(b, 0, 5, 'R', 'c');
  put(b, 0, 2, 'R', 'h'); // 초 차가 그냥 잡을 수 있는 한 차
  put(b, 8, 3, 'P', 'h');
  const s6 = { b, turn: 'c' };
  const res = J.topMoves(s6, 1, 1500);
  const best = res.moves[0];
  eq('AI가 공짜 차를 잡음', [best.from, best.to], [[0, 5], [0, 2]]);
}

console.log(failed === 0 ? '\n모든 테스트 통과' : `\n${failed}개 실패`);
process.exit(failed === 0 ? 0 : 1);
