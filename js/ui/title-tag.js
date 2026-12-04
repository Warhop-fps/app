/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 사람 이름 앞의 칭호 꼬리표('[칭호] 닉네임')를 그리는 작은 도우미. 칭호는 네트워크로 id(ttl)만 오가고,
 *          받는 쪽이 지금 화면 언어로 글자를 고른다. 모르는 id는 칭호 없음으로 본다(남이 보낸 글자를 그대로 보이지 않는다).
 *          이름 자체(id·정렬·이름 맞추기·킬 기록)는 건드리지 않고, 보이는 글자만 바꾼다.
 */
import { h } from './dom.js';
import { isEnglish } from '../core/i18n.js';
import { medalById, normalizeTitleId, titleText } from '../account/titles.js';

/** 칭호 id → '[칭호]' (지금 언어). 없거나 모르는 id면 '' */
export function titleLabel(id, en = isEnglish()) {
  const s = titleText(normalizeTitleId(id), en);
  return s ? `[${s}]` : '';
}

/** 글자만 쓰는 곳(알림 문장 등): '[칭호] 이름'. 칭호가 없으면 이름 그대로 */
export function titledName(name, id, en = isEnglish()) {
  const l = titleLabel(id, en);
  const n = String(name ?? '');
  return l ? `${l} ${n}` : n;
}

/** 특별 칭호(운영자가 준 훈장)인가: 다른 색으로 그린다 */
export function isSpecialTitle(id) {
  const m = medalById(normalizeTitleId(id));
  return !!(m && m.special);
}

/** DOM 꼬리표 <span class="sk-title-tag">[칭호]</span>. 칭호가 없으면 null(h()가 건너뛴다) */
export function titleTag(id) {
  const l = titleLabel(id);
  if (!l) return null;
  return h('span', { class: 'sk-title-tag' + (isSpecialTitle(id) ? ' is-special' : ''), text: l });
}
