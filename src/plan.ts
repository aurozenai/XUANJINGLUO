import { canonicalCode, type Entry, type Side } from './data.ts';

export type PlanSide = Side | 'B' | '';
export type PlanRow = { excerpt: string; entry?: Entry; side: PlanSide; note?: string };
const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sidePattern = '左侧|右侧|双侧|两侧|左右(?:侧)?|左|右|双';
const ambiguous = /禁用|禁针|忌用|避免|不取|不要|不用|不刺|无需|不宜|未取|未用|除外|暂不|勿|如有|若|如果|必要时|可选|择一|或|交替|改为|替换|同时|之前|之后|前取|后取|推荐|既往|禁忌/;
const nonNeedle = /艾灸|按揉|按摩|刮痧|拔罐|按压|贴敷|皮内|电针|放血/;

export function findEntry(text: string, entries: Entry[]) {
  const trimmed = text.trim();
  return entries.find(entry => entry.name === trimmed || entry.code === canonicalCode(trimmed));
}

function decodeSide(value: string | undefined): PlanSide {
  if (!value) return '';
  if (value.startsWith('左右') || /^[双两]/.test(value)) return 'B';
  return value.startsWith('左') ? 'L' : 'R';
}

export function parsePlan(text: string, entries: Entry[]): PlanRow[] {
  const names = entries.map(entry => entry.name).sort((a, b) => b.length - a.length);
  const token = new RegExp(`(?:${names.map(escape).join('|')}|(?<![A-Za-z0-9])(?:EX[- ]?HN|[A-Za-z]{2,5})[- ]?\\d+(?:\\s*\\+)?(?![A-Za-z0-9]))`, 'giu');
  const prefix = new RegExp(`(${sidePattern})\\s*(?:的|取|选)?\\s*$`);
  const suffix = new RegExp(`^\\s*(?:穴)?\\s*(?:\\(\\s*(${sidePattern})\\s*\\)|(${sidePattern})(?=\\s*(?:$|[、;,.]|各|均|取)))`);
  const result: PlanRow[] = [];
  let previousNumber = 0;
  let orderConflict = false;
  for (const segment of text.normalize('NFKC').split(/[。;!?\n\r]+/u).map(value => value.trim()).filter(Boolean)) {
    const number = segment.match(/^(\d{1,3})\s*[.、)．]/)?.[1];
    if (number) {
      if (Number(number) <= previousNumber) orderConflict = true;
      previousNumber = Number(number);
    }
    let previousRow: PlanRow | undefined;
    let previousEnd = 0;
    let previousSide: PlanSide = '';
    const segmentRows: PlanRow[] = [];
    for (const match of segment.matchAll(token)) {
      const start = match.index;
      const end = start + match[0].length;
      const entry = findEntry(match[0], entries);
      const between = segment.slice(previousEnd, start);
      const before = segment.slice(Math.max(previousEnd, start - 10), start);
      const after = segment.slice(end);
      const prefixSide = decodeSide(before.match(prefix)?.[1]);
      const suffixMatch = after.match(suffix);
      const suffixSide = decodeSide(suffixMatch?.[1] ?? suffixMatch?.[2]);
      const listContinuation = /^\s*[、和及与]\s*$/.test(between);
      const side: PlanSide = entry?.points[0].side === 'M' ? 'M' : prefixSide || suffixSide || (listContinuation ? previousSide : '');
      const annotation = previousRow?.entry && /^[\s穴(]*\(\s*$/.test(between) && /^\s*\)/.test(after);
      if (annotation && previousRow?.entry?.code === entry?.code) {
        previousEnd = end;
        continue;
      }
      const notes = [
        !entry ? `编号 ${match[0].trim()} 未收录` : '',
        annotation ? '括号内编号与前面的穴名不一致' : '',
        prefixSide && suffixSide && prefixSide !== suffixSide ? '原文侧别冲突' : '',
        side === 'M' && (prefixSide || suffixSide) ? '原文侧别与正中穴位不一致' : '',
        ambiguous.test(segment) ? '原文含否定、条件或顺序歧义' : '',
        nonNeedle.test(segment) ? '原文含需要区分的操作' : '',
      ].filter(Boolean);
      const row = { excerpt: segment, entry, side, note: notes.length ? notes.join('。') : undefined };
      if (annotation && previousRow) previousRow.note = '括号内编号与前面的穴名不一致';
      segmentRows.push(row);
      previousRow = row;
      previousEnd = end;
      previousSide = side === 'M' ? '' : side;
    }
    const unknownNames = [...segment.matchAll(/(?:取穴[:：]|选取|取用|取|刺)([\p{Script=Han}]{2,8})(?:穴|(?=[、,，。;；\s]|$))|([\p{Script=Han}]{2,5})穴(?=[、,，。;；\s]|$)/gu)]
      .map(match => match[1] ?? match[2])
      .filter(fragment => !names.some(name => fragment.includes(name)));
    if (!segmentRows.length || unknownNames.length) {
      segmentRows.push({ excerpt: segment, side: '', note: unknownNames.length ? `请核对未识别的穴名（${unknownNames.join('、')}）` : '本段未识别到已收录的穴位' });
    }
    result.push(...segmentRows);
  }
  if (orderConflict) {
    result.forEach(row => { row.note = [row.note, '原文编号顺序冲突'].filter(Boolean).join('。'); });
  }
  return result;
}

export function playbackPoints(rows: PlanRow[]) {
  return rows.flatMap(row => {
    if (row.note || !row.entry || !row.side) return [];
    return row.side === 'B' ? row.entry.points.filter(point => point.side !== 'M')
      .sort((a, b) => a.side.localeCompare(b.side)) : row.entry.points.filter(point => point.side === row.side);
  });
}
