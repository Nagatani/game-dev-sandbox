# 01 - Sunset Bay Arcade Racing

Vite + TypeScript + Three.js で作る 3D アーケードレースゲームです。

## 開発サーバーの起動

```bash
cd 01-3d-racing-game
npm install
npm run dev
```

## 操作方法（キーボード）

- `Space` / `Enter`: タイトル画面からレース開始（リザルト画面で即リトライ）
- `W` / `↑`: アクセル
- `S` / `↓`: ブレーキ / バック
- `A`, `D` / `←`, `→`: ハンドル操作
- `Space` / `Shift`: ドリフト（一定時間継続して離すとミニターボ発動）
- `R`: コース中央へ復帰（リザルト画面では即リトライ）
- `M`: サウンドのミュート切り替え（右上のボタンでも切替可）

## ビルド

```bash
npm run build
```
