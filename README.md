# 玄经络 XuanJingLuo v1.0.3

在 3D 人体上演练针灸下针。首页选患者性别与方子，预览取穴顺序和侧别，再开始播放或单步进针。时段按设备时间选中上午或下午，也可手动切换。首次使用请在首页导入方子，右上角「方案库」可复核、编辑和导出。

点击模型穴位或搜索结果即可操作单穴。默认模拟针径 0.30 mm、针长 40 mm、沿针进深 15 mm，可从首页保存常用参数。换方前需给模型上的针全部起针。

## 本地运行

需要 Node.js 22.12 或更新的受支持版本、npm 10+ 和 Git。

```bash
npm ci
npm run setup
npm run dev
```

打开 Vite 输出的本地地址。`setup` 会获取固定版本的 Acu361 和 HuBMAP 女性体表，并构建 `public/data/` 和 `public/models/`。修改本地穴位数据后可单独运行 `npm run data:build`。

## 验证

```bash
npm test
npx playwright install chromium
npm run e2e
npm run build
```

患者性别和模型区的男女选项双向联动。男性使用完整 Acu361 体表，女性使用 HuBMAP 体表。两个模型默认穿半透明平角内裤，可在模型区选择「有衣物」或「无衣物」。女性穴位为近似位置，肌肉与骨骼为配准示意。中性预览默认关闭，可用 `VITE_ENABLE_NEUTRAL_MODEL=true npm run dev` 在开发时启用，或向生产构建传入相同环境变量。

Playwright 会在桌面、iPad 和手机视口测试图谱，并在 `test-results/` 保存截图。

- [产品需求](docs/PRD.md)
- [开发交接](docs/HANDOFF.md)
- [数据与模型许可](LICENSES.md)

## 治疗记录与离线使用

执行方案并起针后，从进度面板选择「生成治疗记录」。右上角的「治疗记录」支持按患者与日期筛选、导出本地备份和清空数据。

```bash
npm run build
npm run preview -- --host 127.0.0.1 --port 4175
```

在生产预览的页脚打开「安装与离线」，可下载当前启用的人体模型资源，默认包含男女图层和衣物共 8 个文件。旧版离线包可从这里补齐两款平角内裤。生产预览和开发服务器使用不同端口时，各自保有自己的浏览器数据。

```bash
npm run e2e:pwa
```

生产验收包含 Chromium 安装条件、模型缓存，以及断网后切换人体和图层。

## 静态部署准备

在香港服务器准备正式 HTTPS 域名后，将 `npm run build` 生成的完整 `dist/` 发布到站点根目录。`index.html`、`sw.js` 和 `manifest.webmanifest` 应可重新验证缓存，带内容哈希的 `assets/` 文件可长缓存。发布后使用正式地址验证模型资源、安装与离线。方案和治疗记录由浏览器按站点地址保存在本地。
