# 项目总览

一个把图片批量换成别的格式的本机小工具：选好格式和参数，拖进来、点一下，逐张转换或打成一个 zip 下载。

## 标识

- 应用 ID：`img-exchange`
- 显示名：图片格式转换工具（英文名 Image Format Converter）
- 版本：由顶箭发布时分配，仓库里不写 `version`
- 运行时：node（`runtime.min_version` 24）

## 技术栈

- 前端：原生 HTML + CSS + ES Module，无框架、无构建步骤
- 转换：全部在浏览器里用 Canvas 完成。PNG/JPG/WebP 走 Canvas 编码；BMP/GIF/ICO/TIFF 的编码器和 TIFF 的解码器都是自己写的纯 JS，所以 Windows 和 Mac 用同一份代码，不带平台相关的二进制
- 后端：Node 标准库 `http` + `node:sqlite`，只做静态文件、`/__health`、设置与历史两个接口
- 数据库：SQLite，两张表 `settings`、`history`
- 其它依赖：无（不装任何 npm 包）

## 目录结构

```text
./
├── manifest.json          应用清单
├── icon.png               应用图标（512×512，256 色索引 PNG，约 141KB）
├── server/
│   ├── main.js            入口：路由、监听 127.0.0.1:TOPARROW_APP_PORT
│   ├── api.js             /api/meta、/api/settings、/api/history
│   ├── db.js              node:sqlite 封装，建表与读写
│   ├── static.js          静态文件与防路径穿越
│   └── paths.js           APP_ROOT / DATA_DIR / DB_FILE
├── lang/zh.json | en.json 界面文案（中英双语）
├── public/
│   ├── index.html         单页界面
│   ├── css/theme.css      配色与基础样式（暖色手作）
│   ├── css/app.css        布局与组件
│   └── js/
│       ├── app.js         状态机、事件绑定、批量调度
│       ├── ui.js          卡片与历史渲染
│       ├── queue.js       导入、类型与体积校验、缩略图
│       ├── convert.js     解码 → 缩放/合成 → 编码，含体积逼近
│       ├── transform.js   目标尺寸计算与画布绘制
│       ├── decode.js      浏览器解码 + TIFF 兜底，HEIC 提示
│       ├── decode-tiff.js 手写 TIFF 解码（无压缩/LZW/Deflate/PackBits）
│       ├── encode/        bmp / gif / ico / tiff / canvas 五个编码器
│       ├── zip.js         手写 ZIP 打包
│       ├── download.js    触发浏览器下载
│       ├── store.js       与后端接口通信，失败静默降级
│       └── i18n.js        语言包加载与静态文案替换
├── _doc/                  规则、计划、变更记录
└── data/                  开发期数据目录（TOPARROW_DATA_DIR，不打包、不入库）
```

## 功能模块

| 模块 | 说明 | 关键路径 |
| --- | --- | --- |
| 导入 | 拖放、选择文件、Ctrl+V 粘贴；校验扩展名与 300MB 上限，同批去重，生成 96px 缩略图 | `public/js/queue.js`、`app.js` |
| 解码 | `createImageBitmap` 为主；BMP/ICO 直接支持；TIFF 自己解；HEIC 明确提示先导出 JPG | `decode.js`、`decode-tiff.js` |
| 转换 | 七种输出：PNG、JPG、WebP、BMP、GIF、ICO、TIFF；质量、无损、尺寸（原始/最长边/比例/宽高）、透明填充、文件命名 | `convert.js`、`transform.js`、`encode/*` |
| 体积上限 | JPG/WebP 填目标体积后二分调质量逼近，压不到会标「压不下去了」 | `convert.js` 的 `encodeByTarget` |
| 批量与打包 | 2~4 并发（取设置），逐张进度，ZIP 打包下载 | `app.js`、`zip.js` |
| 设置与历史 | 语言、默认格式、默认质量存 SQLite；每次转换写一条历史，抽屉里可查可清空 | `server/api.js`、`db.js`、`ui.js` |

## 注意事项

- 本应用在本机顶箭上运行，不部署到云或其它服务器；服务只绑 `127.0.0.1`。
- 资源全部本地化：字体用系统字体栈，图标是仓库里的 `icon.png`，界面里没有任何外部链接和 CDN 引用。
- 写文件只写 `TOPARROW_DATA_DIR`；目录不存在时退到系统临时目录下的 `img-exchange-dev-data`，方便脱离顶箭调试。装到平台上时数据目录不在应用文件夹里（平台按 app id 给目录），应用文件夹里的 `data/` 只出现在直接跑文件夹的调试场景。
- 语言：首次打开按 `TOPARROW_LANG` 决定中/英；用户在应用里选过的语言存进 `settings.lang`，优先级高于环境变量；选「跟随系统」就存 `auto`，下次仍跟随 `TOPARROW_LANG`。
- 图片不会上传：转换全程在浏览器内存里完成，后端只记文件名、格式和体积。
- HEIC/HEIF 不能解码；TIFF 只支持 baseline（无压缩、LZW、Deflate、PackBits），CCITT G3/G4 和 tile 结构会明确报错。
- 动图只取第一帧。
- 改完代码要更新 `_doc/changelog/` 并本地 git 提交。
