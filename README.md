<div align="center">

# Little Planet Portfolio · 瑞峰星球

**一座悬浮在深紫星空中的可漫游 3D 个人作品集小星球。**

拖拽 360° 转动星球、滚轮缩放、点击草地控制小人自动绕水绕建筑散步，走进任意项目地标触发自动换装并展开作品详情与源码。

[![Live Demo](https://img.shields.io/badge/Live_Demo-forge.iamwudi.ltd-67c996?style=flat-square&logo=vercel&logoColor=white)](https://forge.iamwudi.ltd/)
[![Three.js](https://img.shields.io/badge/Three.js-0.183-181717?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-8.x-646cff?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Meshopt](https://img.shields.io/badge/GLB-Meshopt_234KB-3b82f6?style=flat-square)](#性能与加载优化)
[![License](https://img.shields.io/badge/License-MIT-e5e7eb?style=flat-square)](LICENSE)

[在线体验](https://forge.iamwudi.ltd/) · [界面预览](#界面预览) · [核心特性](#核心特性) · [架构与算法](#架构与算法) · [快速开始](#快速开始) · [替换为你的作品](#替换为你的作品)

</div>

---

## 界面预览

<p align="center">
  <img src="docs/media/panorama.jpg" alt="瑞峰星球全景视图：深紫星空、轨道漫游引导、小人迎接气泡与地标导览" width="100%" />
</p>

> **全景视图**：程序化球面地形与连续海湾、实例化疏密树林、环绕卫星与云朵；右侧「星轨航行刻度」实时记录访客操作并支持「随便逛一站」一键漫游，首次进入由地面角色气泡与微光导览签自然引导。

<p align="center">
  <img src="docs/media/closeup-atelier.jpg" alt="近景地标与自动换装：角色沿石板小路走至花园创作亭并自动换上产品设计师装" width="100%" />
</p>

> **近景与自动换装**：点击任意建筑后，角色沿球面 A* 避障路径走向地标入口并按接近/离开滞回半径自动切换主题装扮（头部比例与落脚高度严格保持一致），镜头基于局部地表切平面切入 35° 斜侧舒适视角。

---

## 核心特性

- **单一配置驱动（Zero-Code Customization）**：个人资料、项目清单、封面图、外链、地标位置/朝向/入口、角色装扮、地形与光照参数全部集中于 [`src/data/siteConfig.js`](src/data/siteConfig.js)，替换或增删项目无需改动任何渲染或交互代码。
- **统一球面高度场**：地形网格、海洋/湖泊岸线、地标压平基础、弯曲道路、实例化植被与角色落脚全部查询同一套 `TerrainField.heightAt(n)`，确保底座贴地、道路贴合地形且水岸零深度闪烁。
- **球面 A* 避障寻路**：在焊接细分二十面体网格上构建球面导航图，结合直线可行性检查、A* 寻路与逐段障碍复查路径平滑，角色行进自动绕开海湾、湖泊与建筑足迹，连续点击即时改道且不穿球。
- **关节化角色与物理换装**：使用 Blender 导出的风格化 GLB 头部 + 肩/肘/髋/膝分组关节身体，步幅与摆臂随行进速度同步；换装通过独立弹簧物理驱动弹性形变与披风惯性。
- **非侵入式空间引导**：右侧「星轨航行刻度」实时点亮操作进度与探索点数，配合 3D 投影角色迎接气泡与第一站微光导览签，进入近景特写自动隐退，390px 移动端自动切换为贴底精简交互。
- **极速首屏加载**：所有地标与角色模型均经 Meshopt 压缩并由 `Promise.all` 并发流式加载，地形与交互层首屏秒开，模型到达后以弹性动画弹出落位。

---

## 架构与算法

### 模块分层

```text
little-planet-portfolio/
├── index.html                        # 页面骨架与 HUD / 模态结构
├── vite.config.js                    # Vite 构建配置
├── public/
│   ├── models/                       # Meshopt 压缩 GLB 地标与角色头像（合计 234 KB）
│   └── covers/                       # WebP 作品封面与 2 KB 迷你头像缩略图
├── scripts/
│   └── blender_build_models.py       # Blender 4.2 (bpy) 建模、UV 纹理烘焙与四视图质检脚本
└── src/
    ├── main.js                       # 渲染循环、光照阴影、交互路由与 3D 空间投影
    ├── data/siteConfig.js            # 唯一内容与场景配置入口
    ├── surface/sphereMath.js         # 固定种子噪声、切平面基向量、固定朝向四元数、球面插值
    ├── terrain/
    │   ├── terrainField.js           # 统一高度函数 heightAt(n)、地标压平与可通行判定
    │   └── terrainMesh.js            # 焊接索引球面地形与沿地表弯曲石板道路
    ├── water/waterSystem.js          # 连续海湾、湖泊、岸线泡沫渐变与零 CPU 缓冲重传微闪
    ├── vegetation/vegetationSystem.js# 固定种子多遮罩树林 + 空间哈希避让 + InstancedMesh
    ├── landmarks/landmarkSystem.js   # GLTFLoader + MeshoptDecoder 并发流式加载与弹性入场
    ├── avatar/avatarSystem.js        # GLB 头像挂载、关节步态动画与弹簧物理换装
    ├── navigation/sphericalNav.js    # 焊接二十面体导航图 + 球面 A* + 视线路径平滑
    ├── camera/cameraController.js    # 无万向节死锁四元数轨道、独立缩放与切平面近景镜头
    ├── sky/skyEnvironment.js         # 深紫星空粒子、环绕卫星与风格化体积云
    ├── portfolio/portfolioUI.js      # 作品详情卡、关于我档案卡、目录抽屉与星轨引导
    └── styles/main.css               # 深紫宇宙视觉体系、动效曲线与 390px 窄屏适配
```

### 关键空间坐标与行走管线

```text
球面坐标：n = normalize(direction),  p = n * (R + heightAt(n))
地标朝向：+Y 对齐球面法线 n，+Z 取局部切平面固定 heading，不随摄像机翻转
行走管线：点击地面/地标 → 射线求交转星球局部方向 → 排除水域与建筑足迹
          → 直线可行性检测 / 球面 A* 寻路 → 逐段障碍复查路径平滑
          → 球面 Slerp 插值更新落脚点与前向切线 → 接近/离开滞回自动换装
```

---

## 性能与加载优化

围绕公网弱网环境与轻薄本/移动端流畅度，做了端到端体量与帧率优化：

| 优化项 | 优化前 | 优化后 | 收益 |
| --- | --- | --- | --- |
| 5 个 GLB 模型体积（Meshopt + WebP 纹理） | ~908 KB | **234 KB** | 缩小约 **4×** |
| 封面与头像图片（全量 WebP + 独立缩略图） | ~2.6 MB | **178 KB** | 缩小约 **14×** |
| 地形与水面网格（焊接索引 + 零每帧 CPU 重传） | ~26.8 万非索引顶点 | **~1.9 万索引顶点** | 消除每帧 GPU 缓冲上传卡顿 |
| 首屏加载策略 | 串行等待全部模型 | **并发流式 + 地形秒开** | 线上实测首屏揭幕 **< 1 s** |
| 阴影与像素比 | 每帧全量更新 | **角色移动/模型落位按需更新，DPR ≤ 1.5** | 静置零阴影重绘开销 |

---

## 快速开始

### 环境要求

- Node.js `18+`（推荐 `20+`）与 `npm`

### 本地开发与构建

```bash
git clone https://github.com/iostreamwudi/little-planet-portfolio.git
cd little-planet-portfolio

npm install
npm run dev      # 启动本地开发服务：http://127.0.0.1:5173/
npm run build    # 生成生产静态资源到 dist/
npm run preview  # 本地预览生产构建
```

### 静态部署

本项目构建产物为纯静态文件（`dist/`），可直接部署到 Nginx、Vercel、Cloudflare Pages 或 GitHub Pages：

- **Build Command**: `npm run build`
- **Output Directory**: `dist`

---

## 替换为你的作品

无需修改渲染或交互代码，只需三步即可改造成你自己的小星球作品集：

1. **放入资源**：
   - 将地标 `.glb`（Y 轴朝上、底部中心为原点，建议经 Meshopt 压缩）放入 `public/models/`；
   - 将作品封面图（推荐 WebP）放入 `public/covers/`。
2. **编辑唯一配置文件**：打开 [`src/data/siteConfig.js`](src/data/siteConfig.js)，修改：
   - `brand` & `profile`：星球名称、个人简介、头像与外链；
   - `landmarks`：每个项目的标题、简介、亮点、封面、链接、模型路径、球面锚点 `anchor`、朝向 `heading` 与对应 `outfitId`；
   - `avatar.outfits`：自定义各项目的服装配色与帽饰配件。
3. **可选：自定义建模脚本**：参考 [`scripts/blender_build_models.py`](scripts/blender_build_models.py) 在 Blender 4.2（`bpy`）中批量构建统一玩具比例的倒角地标模型并自动渲染正/侧/背/底四视图质检图。

---

## 开源许可

本项目采用 [MIT License](LICENSE) 开源。你可以自由复用、修改并部署为自己的个人作品集网站。
