# 经络图谱

中文三维经络穴位图谱与针灸示教网站。可旋转和缩放人体，筛选十二经脉与奇经八脉，查询和点选 362 个国标经穴。粘贴中文方案并核对取穴顺序后，可在模型上播放虚拟针动画。方案文本在当前浏览器页面中处理。

## 本地开发

使用 Node.js 24 LTS 和 pnpm 11。在浏览器打开终端显示的本地开发地址。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

在「针灸演示」中点击「填入演示示例」。确认清单后应依次看到左侧合谷、左侧内关、右侧内关和正中百会。手机端可用双指缩放，也可展开或收起穴位索引。

## 代码结构

| 路径 | 职责 |
| --- | --- |
| `src/main.ts` | 页面入口、经络和穴位筛选、方案复核、播放控制 |
| `src/viewer.ts` | Three.js 人体模型、视角、经络走线、穴位拾取和虚拟针 |
| `src/data.ts` | 国标条目和 3D 坐标关联、编号别名、奇经路径、定位摘要 |
| `src/plan.ts` | 中文方案识别、侧别处理、待复核项和播放顺序 |
| `public/assets/` | 随站发布的穴位数据、经络线、人体网格、许可和署名 |
| `scripts/import-standard.mjs` | 从指定版本的标准 PDF 提取索引和定位参考 |
| `test/atlas.test.mjs` | 数据完整性、模型表面坐标、经络路径和方案解析测试 |

标准索引以穴位编号关联坐标。原始坐标以毫米为单位，人体自身的左侧为 +X、头顶方向为 +Y、正面为 +Z。左侧、右侧和正中标记分别使用 `L`、`R`、`M`。查看器以米为单位渲染。迎香侧别按人体解剖方位显示，大肠经在鼻旁交叉。

方案识别使用本地字典和规则。侧别缺失、否定、条件句以及识别不到的内容会进入复核流程。用户修改文本或清单后需要再次确认，双侧条目按左、右依次播放。修改解析逻辑时，请覆盖同一穴位多次出现、穴名与括号编号重复、否定和未知穴位等情况。

## 数据维护与署名

- 国标索引依据 GB/T 12346-2021。重新提取索引时，使用下方链接中的 PDF 版本。条目中的 `section` 和 `page` 指向标准原文。改动后运行测试，逐项核对受影响的编号、定位和侧别。 [国标信息](https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=397548AE7248D3D87DD15E0AB8107185) · [上海中医药大学 PDF](https://zynj.shutcm.edu.cn/_upload/article/files/66/b4/b34a95604d04b0bf686251b2d317/368ea8b0-187c-48a7-a402-ffdf1e11bb99.pdf)
- Acu361 提供 361 个经穴的坐标、14 条经脉的走线和配套的 Z-Anatomy 网格。升级时成套更新 `acu361-points.json`、`meridians.json` 和 `body.glb`，并附带署名与 CC BY-SA 4.0 许可。站点另以两侧攒竹的中点为基准标注印堂（GV24+）。 [上游固定版本](https://github.com/Elwyn921/Acu361/tree/f5cd195b03e65f3fb99c383fae91040ee964830c) · [上游完整署名](public/assets/acu361-attributions.md) · [许可全文](public/assets/acu361-license.txt)
- 冲脉、带脉、阴跷脉、阳跷脉、阴维脉和阳维脉以体表循行示意。当前模型和虚拟针用于教学演示，3D 标注尚未进行独立临床复核。 [奇经八脉](https://www.cqtn.gov.cn/bm/qwsjkw/zwgk_25192/zfxxgkml_bm/jkkp/202402/t20240228_12970105.html) · [八脉交会穴](https://www.sport.gov.cn/qgzx/n5407/c28573064/content.html)

```sh
node scripts/import-standard.mjs "/path/to/GB-T-12346-2021.pdf"
pnpm test
```

## 验证与发布

```sh
pnpm test
pnpm build
pnpm exec vite preview
```

部署目录是 `dist/`，包含首页、模型和数据，可交给静态站点托管。Git 推送与站点发布各自执行。团队可以在自己的托管环境上传经验证的 `dist/`，默认构建以域名根路径为部署位置。

发布前，在支持 WebGL 2 的桌面和手机尺寸视口验证旋转缩放、经络叠加、模型点选以及示例方案的完整播放。禁用 WebGL 后，也应能够浏览穴位索引和定位说明。
