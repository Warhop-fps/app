/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 미리 만든 대원 초상 목록(tools/portraits/cut.py가 만든다, 손으로 고치지 말 것). 대원 id → 파일 내용 해시(캐시 깨기).
 *          목록에 있는 대원은 assets/ui/operators/의 webp(콘셉트 그림에서 오린 앞모습)를 쓰고, 없는 대원(새 대원 등)은 게임이 실시간으로 그린다(engine/avatars.js).
 */
/** 대원 id → 해시 8자리. 다시 만들기: npm run portraits (docs/art/CHARACTER_ART.md 13절) */
export const OPERATOR_PORTRAITS = Object.freeze({
  av_baekho: '4cd21351',
  av_gust: '23303f8b',
  av_heavy: '57fc1d6e',
  av_idol_f: '4a489611',
  av_idol_m: '65bae298',
  av_marksman: '882e6961',
  av_mech: '3a0a0966',
  av_medic: '744b4cc9',
  av_night: 'cc5250f7',
  av_nova: '8733b6cc',
  av_pilot: '8fa9c3e8',
  av_ranger: 'c7ad9983',
  av_sapper: 'f58e9795',
  av_scout: '77474f1d',
  av_signal: 'ea368c36',
  av_specter: '1ab13350',
  av_titan: '90ed522d',
  av_trooper: '84a83e7a',
  av_vector: '6b8f6227'
});

/**
 * 미리 만든 초상 주소. kind = 'card'(480x640, 기본) | 'face'(256x256). 팀과 상관없이 같은 그림이다. 목록에 없는 대원이면 null(실시간으로 그린다)
 * @param {string} id 대원 id
 * @param {string} [team] 팀 id(쓰지 않는다. 실시간 초상과 같은 모양으로 부르게 받는다)
 * @param {string} [kind]
 */
export function operatorPortraitUrl(id, team, kind = 'card') {
  const h = Object.prototype.hasOwnProperty.call(OPERATOR_PORTRAITS, id) ? OPERATOR_PORTRAITS[id] : null;
  if (!h) return null;
  const name = id + (kind === 'face' ? '.face' : '') + '.webp';
  return new URL('../../assets/ui/operators/' + name + '?v=' + h, import.meta.url).href;
}
