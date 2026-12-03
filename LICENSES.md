# 数据与人体模型署名

- **Acu361** — Elwyn921 / Human Motion & Molecular Health Lab, Purdue University。项目使用 [固定版本的数据](https://github.com/Elwyn921/Acu361/tree/f5cd195b03e65f3fb99c383fae91040ee964830c)，许可为 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。上游的 [署名和修改说明](https://github.com/Elwyn921/Acu361/blob/f5cd195b03e65f3fb99c383fae91040ee964830c/ATTRIBUTIONS.md) 解释模型、穴位及经络数据的来源。
- **Z-Anatomy - The libre 3D atlas of anatomy - CC-BY-SA 4.0** — Gauthier Kervyn、Marcin Zielinski 和贡献者。[模型源代码仓库](https://github.com/Z-Anatomy/Models-of-human-anatomy)。
- **BodyParts3D - The Database Center for Life Science - CC-BY-SA 2.1 Japan** — 原始模型由 Kousaku Okubo 创建。[项目与许可证](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html)。
- **HuBMAP 女性体表** — Kristen Browne、Heidi Schlehlein，*3D Reference Organ for Skin, Female v1.3*（2022），采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。玄经络将模型换算为毫米、平移对齐并压缩，移除原始显示材质。[模型记录与 DOI](https://doi.org/10.48539/HBM466.LKPQ.876)
- **Acu361 展示衣物** — Human Motion & Molecular Health Lab, Purdue University，CC BY-SA 4.0。玄经络将同一款平角内裤分别拟合到 Acu361 男性和 CC BY 4.0 的 HuBMAP 女性体表。衣物为独立网格，运行时使用半透明材质。中性预览使用按比例调整的原衣物和裁切后的皮肤网格。
- **Acu361 代码** — [MIT](https://github.com/Elwyn921/Acu361/blob/f5cd195b03e65f3fb99c383fae91040ee964830c/LICENSE-CODE)。前端皮肤裁切的显示做法参考上游 `site/src/viewer/body.ts`。

玄经络把 Acu361 坐标和路径与本项目的穴位条目合并，补入印堂坐标、经外奇穴的皮面投影和六条奇经示意路径，并将人体图层压缩为 Meshopt GLB。衍生点位、走线和 Acu361 衍生 GLB 继续采用 CC BY-SA 4.0。HuBMAP 衍生的 `public/models/female-skin.glb` 采用 CC BY 4.0。国标链接标注定位条目的出处和印刷页码。
