/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 경기 준비물 내려받기. 첫 화면은 가볍게 띄우고, 맵 데이터·대원 모형·1인칭 팔·내 장비 무기 모형은 첫 화면 뒤에 받는다.
 *          대기실은 need()로 그 방의 준비물을 받고, 다 받을 때까지 준비 버튼에 진행률을 보인다(ui/room.js). 받기에 실패한 것도 '끝'으로 센다
 *          (게임은 대신 그릴 것이 있다: 테스트 맵·코드 도형 무기·팔). 너무 오래 걸리면 ITEM_WAIT_MS 뒤에 기다리지 않는다.
 */
/**
 *   const prep = createPrep({ maps, loaders });
 *   prep.need({ mapId, weapons: ['ar_std'] }) → { ready, done, total, pct(0..100) }   같은 준비물이면 다시 받지 않는다
 *   prep.onChange(fn) → 끊는 함수                                                      하나를 받을 때마다 부른다
 *   prep.background({ weapons })                                                       모든 맵과 대원·팔 모형, 내 장비 무기를 뒤에서 받는다
 *
 * loaders: { operators(): Promise, arms(): Promise, weapon(id): Promise, weaponBytes(id): number, armsBytes: number, hasWeapon(id): boolean }
 * 크기(바이트)는 진행률 무게에만 쓴다.
 */
const ITEM_WAIT_MS = 25000;
const MAP_BYTES = 60000;
const OPERATOR_BYTES = 670000;

export function createPrep({ maps, loaders = {} }) {
  /** key → { done, bytes, promise } */
  const items = new Map();
  const listeners = new Set();
  let pinged = 0;

  function ping() {
    if (pinged) return;
    pinged = setTimeout(() => {
      pinged = 0;
      for (const fn of [...listeners]) {
        try { fn(); } catch (err) { console.error('[prep]', err); }
      }
    }, 0);
  }

  /** 준비물 하나를 받기 시작한다(한 번만). 실패·시간 초과도 끝으로 센다 */
  function start(key, bytes, run, isDone = () => false) {
    let it = items.get(key);
    if (it) return it;
    it = { done: isDone(), bytes: Math.max(1, bytes || 1), promise: null };
    items.set(key, it);
    if (!it.done) {
      let timer = 0;
      const finish = () => { clearTimeout(timer); if (!it.done) { it.done = true; ping(); } };
      timer = setTimeout(finish, ITEM_WAIT_MS);
      let p;
      try { p = Promise.resolve(run()); } catch (err) { p = Promise.reject(err); }
      it.promise = p.then(finish, (err) => { console.warn(`[prep] ${key} 받기 실패(대신 그릴 것을 쓴다):`, (err && err.message) || err); finish(); }); // i18n-ok: 개발자용 기록
    }
    return it;
  }

  function mapItem(id) {
    if (!id || !maps || typeof maps.ensureMap !== 'function') return null;
    return start('map:' + id, MAP_BYTES, () => maps.ensureMap(id), () => typeof maps.mapReady === 'function' && maps.mapReady(id));
  }
  const operatorsItem = () => (loaders.operators ? start('operators', OPERATOR_BYTES, loaders.operators) : null);
  const armsItem = () => (loaders.arms ? start('arms', loaders.armsBytes, loaders.arms) : null);
  function weaponItem(id) {
    if (!id || !loaders.weapon || (loaders.hasWeapon && !loaders.hasWeapon(id))) return null;
    return start('weapon:' + id, loaders.weaponBytes ? loaders.weaponBytes(id) : 1, () => loaders.weapon(id));
  }

  function summarize(list) {
    const got = list.filter(Boolean);
    let total = 0, done = 0, n = 0;
    for (const it of got) { total += it.bytes; if (it.done) { done += it.bytes; n++; } }
    const ready = n === got.length;
    return { ready, done: n, total: got.length, pct: ready ? 100 : Math.min(99, Math.floor((done / Math.max(1, total)) * 100)) };
  }

  return {
    need({ mapId, weapons = [] } = {}) {
      return summarize([mapItem(mapId), operatorsItem(), armsItem(), ...[...new Set(weapons)].map(weaponItem)]);
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** 뒤에서 받기: 대원·팔 모형 → 모든 맵(2개씩) → 내 장비 무기 */
    background({ weapons = [] } = {}) {
      operatorsItem();
      armsItem();
      const ids = maps && Array.isArray(maps.MAP_IDS) ? maps.MAP_IDS : [];
      const done = typeof maps.prefetchMaps === 'function'
        ? maps.prefetchMaps(ids.filter((id) => !items.has('map:' + id)))
        : Promise.resolve();
      return done.then(() => { for (const id of ids) mapItem(id); weapons.forEach(weaponItem); });
    },
    dispose() {
      listeners.clear();
      clearTimeout(pinged);
    },
  };
}
