/* =========================================================
 * engine.js — 장기(Janggi) 규칙 엔진 + AI
 * 브라우저 <script>, Web Worker, Node.js 에서 모두 동작
 * 좌표계: x = 0..8 (열, 왼쪽→오른쪽), y = 0..9 (행, 위→아래)
 * 위쪽(한, 'h') / 아래쪽(초, 'c'). 초가 선수.
 * 기물: G궁 S사 E상 H마 R차 C포 P졸
 * ========================================================= */
(function (global) {
  'use strict';

  var VAL = { G: 0, S: 30, E: 30, H: 50, R: 130, C: 70, P: 20 };
  var MATE = 100000;
  var INF = 1e9;
  var TIMEOUT = { timeout: true };
  var ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function opp(s) { return s === 'c' ? 'h' : 'c'; }
  function inBoard(x, y) { return x >= 0 && x <= 8 && y >= 0 && y <= 9; }

  function inPalace(x, y, side) {
    if (x < 3 || x > 5) return false;
    return side === 'h' ? (y >= 0 && y <= 2) : (y >= 7 && y <= 9);
  }

  // 궁성 대각선이 지나는 교차점(모서리 4 + 중앙 1)인지
  function isDiagNode(x, y) {
    if (x < 3 || x > 5) return false;
    if (y === 1 || y === 8) return x === 4;
    if (y === 0 || y === 2 || y === 7 || y === 9) return x === 3 || x === 5;
    return false;
  }

  function samePalace(y1, y2) {
    return (y1 <= 2 && y2 <= 2) || (y1 >= 7 && y2 >= 7);
  }

  // 궁성 대각선을 따라 한 칸 이동 가능한 두 점인지 (모서리↔중앙)
  function diagStep(x1, y1, x2, y2) {
    return isDiagNode(x1, y1) && isDiagNode(x2, y2) &&
      Math.abs(x1 - x2) === 1 && Math.abs(y1 - y2) === 1 &&
      samePalace(y1, y2);
  }

  function initialBoard() {
    var b = new Array(90).fill(null);
    function put(x, y, t, s) { b[y * 9 + x] = { t: t, s: s }; }
    var back = ['R', 'H', 'E', 'S', null, 'S', 'E', 'H', 'R']; // 마상상마 포진
    back.forEach(function (t, x) { if (t) put(x, 0, t, 'h'); });
    put(4, 1, 'G', 'h'); put(1, 2, 'C', 'h'); put(7, 2, 'C', 'h');
    [0, 2, 4, 6, 8].forEach(function (x) { put(x, 3, 'P', 'h'); });
    back.forEach(function (t, x) { if (t) put(x, 9, t, 'c'); });
    put(4, 8, 'G', 'c'); put(1, 7, 'C', 'c'); put(7, 7, 'C', 'c');
    [0, 2, 4, 6, 8].forEach(function (x) { put(x, 6, 'P', 'c'); });
    return b;
  }

  function initialState() { return { b: initialBoard(), turn: 'c' }; }

  /* ---------- 기물별 이동 생성 (수비 무시한 의사 합법수) ---------- */
  function pieceMoves(b, x, y) {
    var p = b[y * 9 + x];
    var res = [];
    // 빈 칸이면 true 반환(슬라이딩 계속), 기물 만나면 false
    function add(tx, ty) {
      if (!inBoard(tx, ty)) return false;
      var q = b[ty * 9 + tx];
      if (!q) { res.push([tx, ty]); return true; }
      if (q.s !== p.s) res.push([tx, ty]);
      return false;
    }

    switch (p.t) {
      case 'G':
      case 'S': {
        for (var i = 0; i < 4; i++) {
          var tx = x + ORTH[i][0], ty = y + ORTH[i][1];
          if (inPalace(tx, ty, p.s)) add(tx, ty);
        }
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (d) {
          var tx = x + d[0], ty = y + d[1];
          if (inPalace(tx, ty, p.s) && diagStep(x, y, tx, ty)) add(tx, ty);
        });
        break;
      }
      case 'R': {
        for (var i2 = 0; i2 < 4; i2++) {
          var dx = ORTH[i2][0], dy = ORTH[i2][1];
          var tx2 = x + dx, ty2 = y + dy;
          while (inBoard(tx2, ty2)) {
            if (!add(tx2, ty2)) break;
            tx2 += dx; ty2 += dy;
          }
        }
        if (isDiagNode(x, y)) {
          [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (d) {
            var px = x, py = y, tx = x + d[0], ty = y + d[1];
            while (diagStep(px, py, tx, ty)) {
              if (!add(tx, ty)) break;
              px = tx; py = ty; tx += d[0]; ty += d[1];
            }
          });
        }
        break;
      }
      case 'C': {
        var lines = ORTH.map(function (d) { return { dx: d[0], dy: d[1], diag: false }; });
        if (isDiagNode(x, y)) {
          [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (d) {
            lines.push({ dx: d[0], dy: d[1], diag: true });
          });
        }
        lines.forEach(function (L) {
          var px = x, py = y, tx = x + L.dx, ty = y + L.dy, jumped = false;
          while (true) {
            if (L.diag) { if (!diagStep(px, py, tx, ty)) break; }
            else if (!inBoard(tx, ty)) break;
            var q = b[ty * 9 + tx];
            if (!jumped) {
              if (q) { if (q.t === 'C') break; jumped = true; } // 포는 포를 넘을 수 없음
            } else {
              if (!q) res.push([tx, ty]);
              else { if (q.s !== p.s && q.t !== 'C') res.push([tx, ty]); break; } // 포는 포를 잡을 수 없음
            }
            px = tx; py = ty; tx += L.dx; ty += L.dy;
          }
        });
        break;
      }
      case 'H': {
        for (var i3 = 0; i3 < 4; i3++) {
          var hdx = ORTH[i3][0], hdy = ORTH[i3][1];
          var lx = x + hdx, ly = y + hdy;
          if (!inBoard(lx, ly) || b[ly * 9 + lx]) continue; // 멱
          var ts = hdx !== 0
            ? [[x + 2 * hdx, y + 1], [x + 2 * hdx, y - 1]]
            : [[x + 1, y + 2 * hdy], [x - 1, y + 2 * hdy]];
          ts.forEach(function (t) {
            if (!inBoard(t[0], t[1])) return;
            var q = b[t[1] * 9 + t[0]];
            if (!q || q.s !== p.s) res.push([t[0], t[1]]);
          });
        }
        break;
      }
      case 'E': {
        for (var i4 = 0; i4 < 4; i4++) {
          var edx = ORTH[i4][0], edy = ORTH[i4][1];
          var l1x = x + edx, l1y = y + edy;
          if (!inBoard(l1x, l1y) || b[l1y * 9 + l1x]) continue;
          var diags = edx !== 0 ? [[edx, 1], [edx, -1]] : [[1, edy], [-1, edy]];
          diags.forEach(function (d) {
            var l2x = l1x + d[0], l2y = l1y + d[1];
            if (!inBoard(l2x, l2y) || b[l2y * 9 + l2x]) return;
            var tx = l2x + d[0], ty = l2y + d[1];
            if (!inBoard(tx, ty)) return;
            var q = b[ty * 9 + tx];
            if (!q || q.s !== p.s) res.push([tx, ty]);
          });
        }
        break;
      }
      case 'P': {
        var f = p.s === 'c' ? -1 : 1;
        [[0, f], [1, 0], [-1, 0]].forEach(function (d) {
          var tx = x + d[0], ty = y + d[1];
          if (!inBoard(tx, ty)) return;
          var q = b[ty * 9 + tx];
          if (!q || q.s !== p.s) res.push([tx, ty]);
        });
        [1, -1].forEach(function (dx2) {
          var tx = x + dx2, ty = y + f;
          if (diagStep(x, y, tx, ty)) {
            var q = b[ty * 9 + tx];
            if (!q || q.s !== p.s) res.push([tx, ty]);
          }
        });
        break;
      }
    }
    return res;
  }

  function findKing(b, side) {
    for (var i = 0; i < 90; i++) {
      var p = b[i];
      if (p && p.t === 'G' && p.s === side) return i;
    }
    return -1;
  }

  // 양 궁이 같은 열에서 마주보면 true (이 구현에서는 금지수로 처리)
  function kingsFacing(b) {
    var kc = findKing(b, 'c'), kh = findKing(b, 'h');
    if (kc < 0 || kh < 0) return false;
    var xc = kc % 9, xh = kh % 9;
    if (xc !== xh) return false;
    var y1 = Math.min((kc - xc) / 9, (kh - xh) / 9);
    var y2 = Math.max((kc - xc) / 9, (kh - xh) / 9);
    for (var y = y1 + 1; y < y2; y++) if (b[y * 9 + xc]) return false;
    return true;
  }

  function isAttacked(b, ti, bySide) {
    var tx = ti % 9, ty = (ti - tx) / 9;
    for (var i = 0; i < 90; i++) {
      var p = b[i];
      if (!p || p.s !== bySide) continue;
      var x = i % 9, y = (i - x) / 9;
      var ms = pieceMoves(b, x, y);
      for (var k = 0; k < ms.length; k++) {
        if (ms[k][0] === tx && ms[k][1] === ty) return true;
      }
    }
    return false;
  }

  function inCheckB(b, side) {
    var ki = findKing(b, side);
    return ki >= 0 && isAttacked(b, ki, opp(side));
  }

  function inCheck(state, side) { return inCheckB(state.b, side || state.turn); }

  function legalMovesFrom(state, x, y) {
    var b = state.b, p = b[y * 9 + x], res = [];
    if (!p || p.s !== state.turn) return res;
    var fi = y * 9 + x;
    pieceMoves(b, x, y).forEach(function (t) {
      var ti = t[1] * 9 + t[0], cap = b[ti];
      b[ti] = p; b[fi] = null;
      var ok = !kingsFacing(b) && !inCheckB(b, p.s);
      b[fi] = p; b[ti] = cap;
      if (ok) res.push([t[0], t[1]]);
    });
    return res;
  }

  function legalMoves(state) {
    var res = [];
    for (var i = 0; i < 90; i++) {
      var p = state.b[i];
      if (!p || p.s !== state.turn) continue;
      var x = i % 9, y = (i - x) / 9;
      legalMovesFrom(state, x, y).forEach(function (t) {
        res.push({ from: [x, y], to: t });
      });
    }
    return res;
  }

  function applyMove(state, from, to) {
    var fi = from[1] * 9 + from[0], ti = to[1] * 9 + to[0];
    var cap = state.b[ti];
    state.b[ti] = state.b[fi];
    state.b[fi] = null;
    state.turn = opp(state.turn);
    return cap;
  }

  function passTurn(state) { state.turn = opp(state.turn); }

  // {over, winner, check} — 둘 차례인 쪽 기준
  function gameStatus(state) {
    var check = inCheck(state, state.turn);
    var any = legalMoves(state).length > 0;
    if (check && !any) return { over: true, winner: opp(state.turn), check: true };
    return { over: false, winner: null, check: check, mustPass: !any };
  }

  /* ---------------------- AI ---------------------- */
  var nodes = 0;

  function evalBoard(b, sideToMove) {
    var sc = 0; // 초 기준 점수
    for (var i = 0; i < 90; i++) {
      var p = b[i];
      if (!p) continue;
      var x = i % 9, y = (i - x) / 9;
      var v = VAL[p.t];
      if (p.t === 'P') {
        v += p.s === 'c' ? Math.max(0, 6 - y) * 3 : Math.max(0, y - 3) * 3; // 전진 보너스
        if (x >= 3 && x <= 5) v += 2;
      }
      if (p.t === 'H' || p.t === 'R') {
        if (x >= 2 && x <= 6 && y >= 2 && y <= 7) v += 3; // 중앙 활동성
      }
      sc += p.s === 'c' ? v : -v;
    }
    return sideToMove === 'c' ? sc : -sc;
  }

  function pseudoAll(b, side) {
    var res = [];
    for (var i = 0; i < 90; i++) {
      var p = b[i];
      if (!p || p.s !== side) continue;
      var x = i % 9, y = (i - x) / 9;
      pieceMoves(b, x, y).forEach(function (t) {
        res.push({ fi: i, ti: t[1] * 9 + t[0] });
      });
    }
    return res;
  }

  function orderMoves(b, moves) {
    moves.forEach(function (m) {
      var cap = b[m.ti];
      m.o = cap ? VAL[cap.t] * 10 + (cap.t === 'G' ? 99999 : 0) - VAL[b[m.fi].t] : 0;
    });
    moves.sort(function (a, b2) { return b2.o - a.o; });
  }

  function negamax(b, turn, depth, alpha, beta, endTime) {
    nodes++;
    if ((nodes & 2047) === 0 && Date.now() > endTime) throw TIMEOUT;
    if (depth === 0) return evalBoard(b, turn);
    var moves = pseudoAll(b, turn);
    orderMoves(b, moves);
    var best = -INF, any = false;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      var cap = b[m.ti];
      if (cap && cap.t === 'G') return MATE + depth; // 상대 궁 잡힘 = 직전 수가 반칙(또는 외통)
      b[m.ti] = b[m.fi]; b[m.fi] = null;
      var sc;
      if (kingsFacing(b)) sc = null; // 마주보기 금지수
      else { any = true; sc = -negamax(b, opp(turn), depth - 1, -beta, -alpha, endTime); }
      b[m.fi] = b[m.ti]; b[m.ti] = cap;
      if (sc === null) continue;
      if (sc > best) {
        best = sc;
        if (sc > alpha) alpha = sc;
        if (alpha >= beta) break;
      }
    }
    if (!any) return evalBoard(b, turn); // 둘 수가 없으면 한 수 쉼으로 간주
    return best;
  }

  // 상위 n개 추천수. timeMs 안에서 점진적으로 깊이를 늘림
  function topMoves(state, n, timeMs) {
    n = n || 3; timeMs = timeMs || 1200;
    var endTime = Date.now() + timeMs;
    var legal = legalMoves(state);
    if (legal.length === 0) return { moves: [], depth: 0 };
    var results = legal.map(function (m) { return { from: m.from, to: m.to, score: 0 }; });
    var doneDepth = 0;
    nodes = 0;
    for (var depth = 2; depth <= 5; depth++) {
      var b = state.b.map(function (p) { return p ? { t: p.t, s: p.s } : null; });
      var cur = [];
      try {
        for (var i = 0; i < results.length; i++) {
          var m = results[i];
          var fi = m.from[1] * 9 + m.from[0], ti = m.to[1] * 9 + m.to[0];
          var cap = b[ti];
          b[ti] = b[fi]; b[fi] = null;
          var sc = -negamax(b, opp(state.turn), depth - 1, -INF, INF, endTime);
          b[fi] = b[ti]; b[ti] = cap;
          cur.push({ from: m.from, to: m.to, score: sc });
        }
      } catch (e) {
        if (e === TIMEOUT) break;
        throw e;
      }
      cur.sort(function (a, b2) { return b2.score - a.score; });
      results = cur;
      doneDepth = depth;
      if (Date.now() > endTime) break;
    }
    return { moves: results.slice(0, n), depth: doneDepth };
  }

  var API = {
    initialState: initialState,
    initialBoard: initialBoard,
    legalMoves: legalMoves,
    legalMovesFrom: legalMovesFrom,
    applyMove: applyMove,
    passTurn: passTurn,
    inCheck: inCheck,
    gameStatus: gameStatus,
    kingsFacing: kingsFacing,
    topMoves: topMoves,
    pieceMoves: pieceMoves,
    VAL: VAL
  };

  // Web Worker로 로드된 경우: 분석 요청 처리
  if (typeof self !== 'undefined' && typeof importScripts === 'function') {
    self.onmessage = function (e) {
      var d = e.data;
      var res = API.topMoves({ b: d.board, turn: d.turn }, d.topN || 3, d.timeMs || 1200);
      self.postMessage({ id: d.id, moves: res.moves, depth: res.depth });
    };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  global.Janggi = API;
})(typeof self !== 'undefined' ? self : globalThis);
