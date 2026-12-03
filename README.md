# 玄经络 XuanJingLuo v2

针灸师临床辅助 Web 应用。当前可本地浏览男性、女性和中性 3D 经络图谱，按名称、拼音、编号或别名查找穴位，也可在选中的穴位上模拟进针、手法、留针计时与起针。右上角「方案库」支持导入、复核、保存和按患者体侧播放方案。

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

女性和中性穴位均为近似位置。女性体表使用 HuBMAP，女性和中性肌肉及骨骼为配准示意。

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

在生产预览的页脚打开「安装与离线」，可下载全部 11 个模型文件。生产预览和开发服务器使用不同端口时，各自保有自己的浏览器数据。

```bash
npm run e2e:pwa
```

生产验收包含 Chromium 安装条件、模型缓存，以及断网后切换人体和图层。

## 静态部署准备

在香港服务器准备正式 HTTPS 域名后，将 `npm run build` 生成的完整 `dist/` 发布到站点根目录。`index.html`、`sw.js` 和 `manifest.webmanifest` 应可重新验证缓存，带内容哈希的 `assets/` 文件可长缓存。发布后使用正式地址验证模型资源、安装与离线。方案和治疗记录由浏览器按站点地址保存在本地。
