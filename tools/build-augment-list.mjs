/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기 증강 전체 목록(docs/AUGMENT_LIST.md)을 카드 표(js/game/horde/cards.js)에서 만든다.
 *          카드를 더하거나 이름·효과·등급·상한을 바꾸면 다시 만든다: node tools/build-augment-list.mjs (tests/augment-list.test.mjs가 어긋남을 잡는다)
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const LIST_PATH = fileURLToPath(new URL('../docs/AUGMENT_LIST.md', import.meta.url));

const TIER_ORDER = ['legend', 'epic', 'rare', 'common'];
const DIFF_NAME = { easy: '이지', normal: '노말', hard: '하드' };
/** 표 칸 안에서 줄과 세로줄이 표를 깨지 않게 */
const cell = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** 카드 한 줄의 '비고' 칸: 난이도 전용·수류탄 증강·고른 순간 효과 */
function notes(c) {
  const out = [];
  if (c.difficulty) out.push(`${DIFF_NAME[c.difficulty] || c.difficulty} 전용`);
  if (c.nade) out.push('수류탄 증강');
  if (c.instant && (c.instant.primary || c.instant.side || c.instant.melee)) out.push('무기가 바뀜');
  return out.join(', ');
}

/** 지금 카드 표로 만든 AUGMENT_LIST.md 내용 */
export async function augmentListSource() {
  const { CARDS, TIERS } = await import('../js/game/horde/cards.js');
  const { CHEST_ODDS, LOOT_TYPES } = await import('../js/game/horde/rules.js');
  const live = CARDS.filter((c) => !c.retired);
  const retired = CARDS.filter((c) => c.retired);
  const lines = [
    '# 좀비 물량 막기 증강 목록',
    '',
    '> 만든 파일이다. 손으로 고치지 않는다. 카드 표(`js/game/horde/cards.js`)를 바꾼 뒤 `node tools/build-augment-list.mjs`로 다시 만든다.',
    '> 제안 규칙·능력치 계산·카드마다의 자세한 설명은 `docs/AUGMENTS.md`.',
    '',
    `제안에 나오는 카드 ${live.length}장(${TIER_ORDER.map((tier) => `${TIERS[tier].name} ${live.filter((c) => c.tier === tier).length}`).join(' · ')}), 제안에서 빠진 카드 ${retired.length}장.`,
    '',
    '## 보물 상자',
    '',
    '보스를 잡으면 보물 상자 하나가 떨어진다. 빛기둥 색이 등급이고, 주운 사람은 그 등급 이상의 증강 하나를 고른다(그 등급 이상이 모자라면 한 등급씩 낮춰 채우고 일반은 내지 않는다).',
    '',
    '| 상자 | 확률 | 제안 |',
    '|---|---|---|',
    ...CHEST_ODDS.map(([kind, p]) => `| ${cell(LOOT_TYPES[kind].name)} | ${p}% | ${cell(TIERS[LOOT_TYPES[kind].grade].name)}${LOOT_TYPES[kind].grade === 'legend' ? '만' : ' 이상'} |`),
    ''
  ];
  for (const tier of TIER_ORDER) {
    const cards = live.filter((c) => c.tier === tier);
    lines.push(`## ${TIERS[tier].name} (${cards.length}장)`, '', '| 증강 | id | 효과 | 최대 | 스테이지 | 비고 |', '|---|---|---|---|---|---|');
    for (const c of cards) lines.push(`| ${cell(`${c.icon} ${c.name}`)} | \`${c.id}\` | ${cell(c.desc)} | ${c.max || ''} | ${c.minStage > 1 ? `${c.minStage}~` : ''} | ${cell(notes(c))} |`);
    lines.push('');
  }
  lines.push('## 제안에서 빠진 카드', '', '예전 기록과 전송 번호를 읽기 위해 남겨 둔 카드다. 새로 제안되지 않는다.', '', '| 증강 | id | 등급 |', '|---|---|---|');
  for (const c of retired) lines.push(`| ${cell(`${c.icon} ${c.name}`)} | \`${c.id}\` | ${cell(TIERS[c.tier].name)} |`);
  lines.push('');
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(LIST_PATH, await augmentListSource());
  console.log('wrote', LIST_PATH);
}
