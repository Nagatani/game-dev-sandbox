# 01 - 3D Arcade Racing

Vite + TypeScript + Three.js で作る 3D アーケードレースゲームです。

## 開発サーバーの起動

```bash
cd 01-3d-racing-game
npm install
npm run dev
```

## 操作方法

タイトル画面の **CONTROLS** から `AUTO`（併用）/ `KEYBOARD` / `GAMEPAD` をプレイ前に切り替えられます。

### キーボード
- `Space` / `Enter`: タイトル画面からレース開始（リザルト画面で即リトライ）
- `W` / `↑`: アクセル
- `S` / `↓`: ブレーキ / バック
- `A`, `D` / `←`, `→`: ハンドル操作
- `Space` / `Shift`: ドリフト（一定時間継続して離すとミニターボ発動）
- `R`: コース中央へ復帰（リザルト画面では即リトライ）
- `M`: サウンドのミュート切り替え（右上のボタンでも切替可）

### ゲームパッド（Xbox / PlayStation / Switch Pro 等の標準コントローラー）
- `Start` / `A (×)`: レース開始・即リトライ
- `B (○)` / `Select`: リザルトからコース選択へ戻る
- `左スティック` / `十字キー左右`: ハンドル操作
- `RT (R2)` / `A (×)`: アクセル
- `LT (L2)` / `X (□)`: ブレーキ / バック
- `RB (R1)` / `LB (L1)` / `B (○)`: ドリフト
- `Y (△)` / `Select`: コース中央へ復帰

## ビルド

```bash
npm run build
```
