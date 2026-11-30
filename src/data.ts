export type Vec = [number, number, number];
export type Side = 'L' | 'R' | 'M';
export type Point = { id: string; code: string; side: Side; pos: Vec };
export type Entry = {
  code: string; name: string; pinyin: string; section: string; page: number;
  region: string; references: string[]; distances: string[]; channel: string; points: Point[];
};
export type Route = { points: Vec[]; codes?: string[]; knots?: number[] };
export type Channels = Record<string, { lines: Record<string, Route[]> }>;

const definitions = [
  ['LU', '手太阴肺经', '#7ee3bc'], ['LI', '手阳明大肠经', '#e9cb75'],
  ['ST', '足阳明胃经', '#f6ad75'], ['SP', '足太阴脾经', '#b9d17d'],
  ['HT', '手少阴心经', '#fa8c89'], ['SI', '手太阳小肠经', '#f1a6bc'],
  ['BL', '足太阳膀胱经', '#79b7fa'], ['KI', '足少阴肾经', '#97a2fc'],
  ['PC', '手厥阴心包经', '#dc9aee'], ['TE', '手少阳三焦经', '#e9a490'],
  ['GB', '足少阳胆经', '#a6dd86'], ['LR', '足厥阴肝经', '#46c8a6'],
  ['GV', '督脉', '#cca8ff'], ['CV', '任脉', '#82dad6'],
  ['CH', '冲脉', '#fbd985'], ['DM', '带脉', '#efaab9'],
  ['YQ', '阴跷脉', '#a5c9f5'], ['AQ', '阳跷脉', '#ed916b'],
  ['YW', '阴维脉', '#abc894'], ['AW', '阳维脉', '#ad9ee5'],
];
export const channelList = definitions.map(([id, name, color]) => ({ id, name, color }));
export const channels = new Map(channelList.map(channel => [channel.id, channel]));
export const sides = { L: '左侧', R: '右侧', M: '正中' };
export const standardUrl = 'https://zynj.shutcm.edu.cn/_upload/article/files/66/b4/b34a95604d04b0bf686251b2d317/368ea8b0-187c-48a7-a402-ffdf1e11bb99.pdf';

export const extraordinary = {
  CH: { anchor: 'SP4', route: ['ST30', 'KI11', 'KI15', 'KI19', 'KI21', 'CV22'], summary: '腹部示意从腹股沟附近沿足少阴经上行，向上至咽喉。' },
  DM: { anchor: 'GB41', route: ['LR13', 'GB26', 'GB27', 'GB28'], summary: '体表示意从胁下沿腰腹环绕。' },
  YQ: { anchor: 'KI6', route: ['KI6', 'KI8', 'SP9', 'SP12', 'ST12', 'BL1'], summary: '体表示意自内踝经过下肢内侧，向上至眼内眦。' },
  AQ: { anchor: 'BL62', route: ['BL62', 'BL61', 'BL59', 'GB29', 'SI10', 'LI15', 'LI16', 'ST4', 'ST3', 'ST1', 'BL1', 'GB20'], summary: '体表示意自外踝沿体外侧上行，经肩面至眼内眦及项后。' },
  YW: { anchor: 'PC6', route: ['KI9', 'SP13', 'SP15', 'SP16', 'LR14', 'CV22', 'CV23'], summary: '体表示意沿下肢内侧上行，经腹部至咽喉。' },
  AW: { anchor: 'TE5', route: ['BL63', 'GB35', 'GB29', 'SI10', 'TE15', 'GB21', 'GB13', 'GB14', 'GB15', 'GB16', 'GB17', 'GB18', 'GB19', 'GB20', 'GV16', 'GV15'], summary: '体表示意沿下肢外侧上行，经肩和头侧至项后。' },
};
export type ExtraId = keyof typeof extraordinary;
export function isExtra(id: string): id is ExtraId {
  return Object.hasOwn(extraordinary, id);
}

export function canonicalCode(input: string) {
  const aliases: Record<string, string> = { DU: 'GV', RN: 'CV', REN: 'CV', UB: 'BL', SJ: 'TE', TB: 'TE', LV: 'LR', EXHN: 'EXHN' };
  const code = input.normalize('NFKC').toUpperCase().replace(/[\s-]/g, '');
  if (code === 'EXHN3') return 'GV24+';
  return code.replace(/^([A-Z]+)0*(\d)/, (_, prefix: string, number: string) => (aliases[prefix] ?? prefix) + number);
}

export async function fetchAsset<T>(name: string): Promise<T> {
  const response = await fetch(new URL(`./assets/${name}`, document.baseURI));
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.json() as Promise<T>;
}

export function assembleEntries(
  standard: Omit<Entry, 'channel' | 'points'>[],
  source: { points: Point[] },
): Entry[] {
  const index = new Map<string, Point[]>();
  for (const original of source.points) {
    // The large-intestine route crosses at the nose. Display and playback use anatomical side.
    const side: Side = original.pos[0] > 0 ? 'L' : 'R';
    const point = original.code === 'LI20' ? { ...original, side, id: `LI20_${side}` } : original;
    const points = index.get(point.code) ?? [];
    points.push(point);
    index.set(point.code, points);
  }
  const brow = index.get('BL2');
  if (brow?.length !== 2) throw new Error('Missing bilateral glabella landmarks');
  const [, y, z] = brow[0].pos.map((value, axis) => (value + brow[1].pos[axis]) / 2) as Vec;
  index.set('GV24+', [{ id: 'GV24+_M', code: 'GV24+', side: 'M', pos: [0, y, z] }]);
  return standard.map(entry => {
    const points = index.get(entry.code);
    if (!points?.length) throw new Error(`No 3D coordinates for ${entry.code}`);
    return { ...entry, channel: entry.code.slice(0, 2), points };
  });
}

export const regionalNotes: Record<string, string> = {
  GV28: '位于口内上方，在上唇系带连到上牙龈的位置。',
  'GV24+': '取两眉内端之间的中央凹陷，也就是两侧攒竹的中点。',
  LI4: '在手背，第 2 掌骨中段靠拇指的一侧。',
  ST36: '在小腿前面，犊鼻下方约 3 骨度寸，靠近胫骨前嵴外侧。',
  PC6: '在前臂掌侧，腕掌侧远端横纹上方 2 骨度寸，位于两条肌腱之间。',
  PC9: '在手中指尖端的中央。',
  GV20: '在头顶正中，距前发际约 5 骨度寸，两耳尖连线可作为参考。',
};

export function locationSummary(entry: Entry) {
  if (regionalNotes[entry.code]) return regionalNotes[entry.code];
  const terms = [entry.region, ...entry.references].filter(Boolean);
  const unique = [...new Set(terms)];
  return [
    unique.length ? `定位参考为${unique.join('、')}。` : '在三维模型上查看此穴的位置。',
    entry.distances.length ? `标准中的距离提示为${entry.distances.join('、')}。` : '',
  ].join('');
}
