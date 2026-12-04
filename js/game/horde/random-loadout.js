/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 올랜덤 증강의 무작위 장비. 같은 판·스테이지·사람이면 늘 같은 네 슬롯(주무기·보조·칼·투척)을 고르고, 낮은 확률로 전용 장비(무한 연사 샷건·볼링공)를 준다.
 */
import { GRENADE_IDS, MELEE_IDS, PRIMARY_IDS, SECONDARY_IDS, getDef } from '../../weapons/defs.js';
import { hashSeed, makeRng } from './rules.js';

const regular = (ids) => ids.filter((id) => !getDef(id).cardOnly && id !== 'gv_gun');
const POOLS = [regular(PRIMARY_IDS), regular(SECONDARY_IDS), regular(MELEE_IDS), regular(GRENADE_IDS)];
const RARE_CHANCE = 0.02;

/** The same round and player always get the same loadout, including after a respawn. */
export function randomHordeLoadout(seed, playerId, stage) {
  const rng = makeRng(hashSeed(seed, playerId, 'allRandom'));
  const rare = makeRng(hashSeed(seed, playerId, stage, 'allRandomRare'));
  // Shuffle the order, then advance through each slot's cycle without repeating adjacent weapons.
  const ids = POOLS.map((pool) => {
    const order = pool.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order[(Math.max(1, stage) - 1) % order.length];
  });
  if (rare() < RARE_CHANCE) ids[0] = 'sg_random';
  if (rare() < RARE_CHANCE) ids[3] = 'gr_bowling';
  return ids;
}
