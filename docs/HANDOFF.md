# 玄经络 v2 交接说明

> 更新时间：2026-12-03。本文件说明项目当前做到哪里、各文件是什么、下一步怎么做。需求以 [PRD.md](PRD.md) 为唯一依据，本文件只记录实施进度和决策。

## 一句话现状

项目停在里程碑 **M0（脚手架）中途**：依赖已安装，主数据源 Acu361 已固定版本并可拉取，361 个经穴、50 个经外奇穴和 6 条奇经的中文临床文字已由 AI 起草完毕（**未经针灸师复核**）。**应用代码、构建脚本、测试和 3D 界面都还没有开始写**，目前无法运行任何页面。代码尚未提交到 git。

## 环境要求

- Node.js 22 及以上（开发时用的是 v26.3.0），npm 10 及以上。
- git（拉取 Acu361 用）。
- Python 3 不是必需的，只在检查数据时临时用过。

## 快速上手

```bash
npm install
```

```bash
npx playwright install chromium
```

```bash
npm run data:fetch
```

`data:fetch` 会把 Acu361 拉到 `vendor/acu361`，并固定在 commit `f5cd195b03e65f3fb99c383fae91040ee964830c`。重复执行时，如果已经在该 commit 上会直接跳过。

注意：`package.json` 里已经写好了 `dev`、`build`、`test`、`e2e`、`data:build` 等脚本，但对应的文件（`vite.config.ts`、`tsconfig.json`、`src/`、`scripts/build-data.ts`、测试文件）**还不存在**，运行会报错。这些脚本名是预留的约定，接手后按名字补上即可。

## 目录与文件

| 路径 | 状态 | 说明 |
| --- | --- | --- |
| `docs/PRD.md` | 完成 | 产品需求文档，唯一需求依据 |
| `docs/HANDOFF.md` | 完成 | 本文件 |
| `package.json` / `package-lock.json` | 完成 | 依赖已装好，版本见下文 |
| `scripts/fetch-acu361.mjs` | 完成 | 拉取固定版本的 Acu361 到 `vendor/acu361` |
| `scripts/lib/glb.ts` | 完成（未测） | 自写的 GLB 读取器，只支持 Acu361 原始文件的格式（未压缩、float32 顶点、uint32 索引、无节点变换） |
| `vendor/acu361/` | 拉取生成 | 不提交到 git，用 `npm run data:fetch` 重新生成 |
| `data/authored/points/g1.json`～`g4.json` | AI 草稿 | 361 个经穴的中文临床文字 |
| `data/authored/points/_codes_g*.txt` | 中间文件 | 给起草用的穴位编号清单，可删除 |
| `data/authored/extra-points.json` | AI 草稿 | 50 个经外奇穴 |
| `data/authored/vessels.json` | AI 草稿 | 冲、带、阴跷、阳跷、阴维、阳维六脉的示意路径 |

### 已安装的主要依赖

- 运行时：react 19、react-dom 19、three 0.180、@react-three/fiber 9、@react-three/drei 10、zustand 5、dexie 4、dexie-react-hooks、radix-ui、lucide-react、sonner、clsx、tailwind-merge、class-variance-authority、workbox-window。
- 开发：vite 7、@vitejs/plugin-react 5（6.x 要求 vite 8，所以锁在 5）、tailwindcss 4 + @tailwindcss/vite、tw-animate-css、vite-plugin-pwa 2、vitest 4、@playwright/test、fake-indexeddb、tsx、typescript 5.9、gltfpack 1.3、meshoptimizer 1.3。
- shadcn/ui 还没有初始化（`components.json` 未生成）。

## 数据源：Acu361

- 仓库：<https://github.com/Elwyn921/Acu361>，数据 CC BY-SA 4.0，代码 MIT。
- 内容：361 个 WHO 经穴共 670 个点（309 个双侧穴 × 左右 + 52 个正中穴），14 条经脉的皮面走线，27 条骨度尺和 19 个体表标志点，以及 Z-Anatomy 男性模型的 7 个图层（皮肤、骨骼、韧带、肌肉、内脏、血管、神经），原始文件共约 60 MB。
- **坐标系**：单位毫米；**+x 指向患者身体左侧**，+y 向上（脚底 y=0，身高 1709.5 mm），+z 指向前方（人体面向 +z）。渲染时需要换算成米（÷1000）。屏幕左右与患者左右的对应关系由这个坐标系决定，PRD 要求界面始终标出患者左右。
- 点 id 形如 `LU1_L`、`LU1_R`、`GV20_M`。
- 关键文件：`data/points.json`（字段 `pos`、`nearest_bone`、`bone_distance_mm`），`data/meridians.json`（每条经脉分左右，每段有 `codes`、`knots`、`points`，已经贴着皮面偏移 1.2 mm），`data/rulers.json`（`landmarks` 和 `rulers`），`schema/glb_conventions.md`（模型格式说明，必读）。
- Acu361 自带的网站代码（`site/`）里有可参考的做法：用 gltfpack 做 meshopt 压缩（参数 `-cc -ce ext -vp 16 -kn -ke`）、给男性模型加一件遮挡生殖器的“衣服”（`display/garment.glb`）、隐藏生殖器相关的内部结构等。
- **注意**：开发环境的自动安全检查拒绝了直接运行 Acu361 仓库里的脚本（`site/scripts/*.mjs`），所以项目里改用自写的 `scripts/lib/glb.ts`。如需复用 Acu361 的 MIT 代码，应先审阅再复制到本仓库，并在许可证清单里注明。

GB/T 40997-2021（经外奇穴）的原文 PDF 可以在上海中医药大学网站找到：<https://zynj.shutcm.edu.cn/_upload/article/files/66/b4/b34a95604d04b0bf686251b2d317/72823dbe-8f55-4e2b-b98b-ff106160f598.pdf>。GB/T 12346-2021（经穴）的原文还没有取得，“国标页码来源”字段目前无数据。

## 已起草的数据格式

### 经穴（`data/authored/points/g*.json`）

四个文件按经脉分组：g1 为肺、大肠、胃、脾（97 穴），g2 为心、小肠、膀胱（95 穴），g3 为肾、心包、三焦、胆（103 穴），g4 为肝、督、任（66 穴），合计 361 穴，顺序与 Acu361 一致。每条记录：

```json
{
  "code": "LU1",
  "location": "定位描述（国标措辞）",
  "cun": "骨度分寸部分，如 前正中线旁开6寸",
  "aliases": ["别名"],
  "special": ["特定穴类别，如 募穴、交会穴"],
  "needling": { "method": "直刺|斜刺|平刺|点刺出血", "note": "针刺说明", "depthCun": [0.5, 0.8] },
  "cautions": ["禁忌"],
  "danger": "lung|vessel|nerve|eye|medulla|viscera|pregnancy 或 null",
  "indications": ["主治"]
}
```

中文名、拼音和坐标不在这里，构建时按 `code` 和 Acu361 合并。

### 经外奇穴（`data/authored/extra-points.json`）

50 个，定位文字依据 GB/T 40997-2021。去掉了口鼻腔内的穴（内迎香、聚泉、海泉、金津、玉液），印堂不在这里（按国标作为督脉 GV24+ 单独处理，**还没有做**）。下极俞、腰奇已被 GB/T 40997 删除，三角灸不在国标中，这三个按教材保留并在文字中注明。没有国标编号的穴位用了自定义 id，例如 `EX-HN-Anmian`。

每个穴位有一个 `recipe` 字段，用于计算 3D 位置：

```json
"recipe": { "L": { "TE23_L": 0.5, "GB1_L": 0.5 }, "offsetMm": [0, 0, -20] }
```

含义是左侧点（或正中点）= 若干 Acu361 点的加权平均 + 毫米偏移；锚点也可以写成 `landmark:patella_base_L`，引用 `rulers.json` 的标志点。右侧点由 x 取反得到。算出后需要投影到皮肤表面。起草时检查过，大多数点离皮面 3 mm 以内，以下 10 个需要移动 6～11 mm 才能贴到皮面，精度最低：颈百劳、血压点、腰宜、腰眼、腰奇、内膝眼、中泉、翳明、安眠、三角灸。耳尖、牵正位于耳部粗网格上，需要目视检查。

十宣、八邪、八风、四缝、四神聪、夹脊等多点穴目前只存了一个代表点，定位文字中写明了是哪一个。

### 奇经（`data/authored/vessels.json`）

```json
{ "id": "PV", "name": "冲脉", "nameEn": "...", "course": "循行示意文字",
  "intersections": ["交会穴编号"], "confluent": "SP4", "path": ["按顺序经过的穴位编号"] }
```

`path` 中个别编号不是交会穴，只是为了让示意线走得合理（例如阴跷经过 LR8、ST12）。阴维的路径经过任脉的 CV22、CV23，左右两条线会在正中线汇合。

## 需要针灸师复核的内容

以上文字全部由 AI 依据教材和国标的记忆起草，**没有逐条对照原文**。PRD 要求复核后才能标为“已复核”，所以构建时应把这些数据的精度等级一律设为“待复核”。起草时已标出的疑点：

- **危险区域标签是判断而非教材原文**：
  - 胸膜（lung）：小肠经的 SI9、SI10、SI13；胸部的 ST11～ST18、SP17～SP21；LR14 期门、GB22、GB23；背部 BL11～BL21、BL41～BL50。
  - 孕妇（pregnancy）：八髎（BL31～BL34）、CV1～CV7、KI11～KI15。
  - 血管（vessel）：SI17、LI13、LI18、LR10～LR12、CV22 天突、BL40。另外 TE22 的文字提到避开动脉但没有打血管标签。
  - 内脏（viscera）：ST19～ST21、GV1 长强、CV14、CV15、LR13、KI21、GB24。
- **不针或以灸为主的穴位**：ST17 乳中、CV8 神阙，以及经外奇穴中的肘尖、大骨空、小骨空、内踝尖、外踝尖、三角灸，参考深度存为 `[0, 0]`。`method` 字段没有“灸”这一选项，暂时填的是最接近的针法，需要扩展数据结构。
- **不确定的别名**（举例）：SI1 小吉、SI18 兑骨、BL2 员在/始光、BL52 精宫、CV5 石门的利机/精露/丹田、GV1 长强、GV15 哑门、CV24 承浆、CV23 廉泉、LR6 中都、LR5 蠡沟、LR13 章门、KI2、KI3、KI7、KI12～KI14、PC2、PC8、TE4、TE6、TE18、LU9、LI3、LI5、ST9、SP8。
- **交会穴标签不完整**：只标了有把握的，GV2、CV18～CV21 等未标；胆经头部的 GB16～GB19 可能标多了。
- **定位措辞待核对**：BL9、GB4～GB6、GB10～GB11、GB31、GB32、SP13、SP14。

## 尚未开始的工作（按建议顺序）

1. **补齐脚手架（M0）**：`vite.config.ts`（含 react、tailwind、vite-plugin-pwa 插件）、`tsconfig.json`、`index.html`、`src/main.tsx`、Tailwind 主题（米白/墨黑底、朱砂和青绿点缀、衬线标题、深浅色）、初始化 shadcn/ui、`.claude/launch.json`（如在 Claude 桌面版里预览）。
2. **数据构建脚本 `scripts/build-data.ts`**（对应 `npm run data:build`）：
   - 合并 Acu361 坐标与 `data/authored` 文字，生成带版本号的 JSON 到 `public/data/`。
   - 用 gltfpack 压缩模型到 `public/models/`（PRD 要求 Draco 或 meshopt）。
   - 计算经外奇穴坐标并投影到皮肤。
   - 生成别名索引，加入 PRD 要求的“阴陵穴→阴陵泉”、组合穴“腹五针”（中脘、关元、左天枢、右天枢、气海）、待复核的自定义穴“大鱼际穴”。
   - 数据完整性检查：362 穴都有坐标、坐标在皮面容差内、经脉走线连续、别名不冲突（PRD“测试与验收”第一条）。
3. **纯逻辑模块和单元测试（M4 的核心，可先做）**：方案文本解析器、单侧规则、穴位搜索（中文名、拼音、编号、别名）。PRD 已给出 4 个示例方案和完整的测试清单，可以直接写成 Vitest 用例。
4. **3D 场景（M1）**：男性模型、图层开关、四个预设视角、患者左右标注、经脉和穴位显示、穴位详情面板。
5. **女性和中性模型（M2）**：见下方“待决定事项”。
6. **模拟针刺（M3）**、**方案库与执行（M4）**、**治疗记录与 PWA（M5）**。
7. **许可证清单**：`LICENSES.md` 或 `ATTRIBUTIONS.md`，至少写明 Acu361（CC BY-SA 4.0 / MIT）、Z-Anatomy（CC BY-SA 4.0）、BodyParts3D（CC BY-SA 2.1 JP）。因为数据是 CC BY-SA，衍生数据也要按同一许可发布。
8. **端到端测试**：Playwright，桌面、iPad、手机三种视口截图。

## 待决定事项

- **女性和中性人体模型**：Acu361 只有男性模型。需要找一个许可证兼容（CC BY-SA 或更宽松）的女性模型；或者先把男性网格变形作为占位，所有穴位标为“近似位置”。需要项目负责人决定。
- **参考项目的许可证**：PRD 提到的 rsorero/meridian-map-3d 和 aurozenai/XUANJINGLUO 在 GitHub 上没有声明许可证，JICio/tcm-3d 的许可证是 NOASSERTION（未识别）。在没有明确许可前，只能参考交互思路，**不能复制代码或模型**。
- **GB/T 12346-2021 原文**：PRD 要求详情里显示“国标页码来源”，需要取得原文才能填写。

## 注意事项

- `vendor/` 和 `node_modules/` 不要提交，已写入 `.gitignore`。
- 起草数据的过程中用过 `/tmp` 下的临时目录，里面的东西都不是项目的一部分，可以忽略。
- 临床内容一律视为待复核；界面上要按 PRD 第 8 条固定显示安全声明。
