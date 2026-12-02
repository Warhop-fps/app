/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시험용 도우미. supabase/schema.sql(번호 마이그레이션을 이어 붙인 사본)에서 지금 서버에 남는 함수 정의만 고른다.
 *          뒤 번호 파일이 같은 함수를 create or replace로 다시 정의하면 마지막 정의를 첫 정의 자리에 둔 글을 돌려준다(마지막 정의가 이긴다).
 */

/** 함수 정의의 첫 줄: create or replace function public.이름( */
const HEAD_RE = /^create or replace function public\.(\w+)\(/;

/**
 * 같은 함수가 여러 번 정의돼 있으면 마지막 정의를 첫 정의 자리에 둔 SQL. 다른 문장은 그대로 둔다(뒤쪽 정의가 있던 줄은 빈 줄이 된다).
 * 함수 본문은 첫 줄부터 `$$;`로 끝나는 줄까지로 본다(이 저장소의 SQL 함수는 모두 그렇게 끝난다).
 * @param {string} sql
 * @returns {string}
 */
export function effectiveSql(sql) {
  const nl = sql.includes('\r\n') ? '\r\n' : '\n';
  const lines = sql.split(nl);
  const defs = [];   // { name, from, to }
  for (let i = 0; i < lines.length; i++) {
    const m = HEAD_RE.exec(lines[i]);
    if (!m) continue;
    let j = i;
    while (j < lines.length - 1 && !/\$\$;\s*$/.test(lines[j])) j++;
    defs.push({ name: m[1], from: i, to: j });
    i = j;
  }
  // 이름마다: 마지막 정의의 글을 첫 정의 자리에 두고 나머지는 지운다. 함수가 원래 있던 절(앞뒤 문장과의 순서)이 그대로라
  // 시험이 '이 함수 다음에 저 문장' 같은 자리 대조를 계속 할 수 있다
  const byName = new Map();
  for (const d of defs) { if (!byName.has(d.name)) byName.set(d.name, []); byName.get(d.name).push(d); }
  const out = [];
  let i = 0;
  const firstAt = new Map(), drop = new Set();
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    firstAt.set(list[0].from, { first: list[0], last: list[list.length - 1] });
    for (const d of list.slice(1)) for (let k = d.from; k <= d.to; k++) drop.add(k);
  }
  while (i < lines.length) {
    const r = firstAt.get(i);
    if (r) { out.push(...lines.slice(r.last.from, r.last.to + 1)); i = r.first.to + 1; continue; }
    out.push(drop.has(i) ? '' : lines[i]);
    i++;
  }
  return out.join(nl);
}

/** 여러 번 정의된 함수 이름 목록(시험이 "다시 정의한 함수"를 확인할 때 쓴다) */
export function redefined(sql) {
  const count = new Map();
  for (const line of sql.split(/\r?\n/)) {
    const m = HEAD_RE.exec(line);
    if (m) count.set(m[1], (count.get(m[1]) || 0) + 1);
  }
  return [...count].filter(([, n]) => n > 1).map(([name]) => name).sort();
}
