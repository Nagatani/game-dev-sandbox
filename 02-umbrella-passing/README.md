# 02 - Umbrella Passing（雨の日の傘さしすれ違い）

Vite + TypeScript + Three.js + Web Audio API で作る一人称 3D アクションゲームです。

## 開発サーバーの起動

```bash
cd 02-umbrella-passing
npm install
npm run dev
```

## 操作方法

- 自動前進（`W` / `↑`: 速歩き、`S` / `↓`: ゆっくり歩く）
- `A`, `D` / `←`, `→`: 歩道内の左右移動
- マウス移動: 傘の傾き（左右）と高さ（上下）を操作
- `左クリック長押し` / `Space長押し`: 傘をすぼめる（狭い隙間を抜ける切り札）
- `右クリック長押し`: 傘を右横に倒して車道からの水しぶきをガード
- `R`: リトライ
- `M`: サウンドのミュート切り替え（右上ボタンでも切替可）

## ビルド

```bash
npm run build
```
