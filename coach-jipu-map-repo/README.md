# 大客車・寄鋪逛逛（改造自 train-station-map 靜態資料管線架構）

原本的 [`tongxiaooppo-boop/train-station-map`](https://github.com/tongxiaooppo-boop/train-station-map) **沒有使用 Google Maps API**，而是透過 `scripts/pipeline.ts` 每天抓取政府開放資料，預先算好各點周邊距離後輸出成靜態 JSON 到 `public/data/`，再以 Leaflet 呈現。

本改造包完全比照同一套架構，將主題改成**全台大客車停車場（含臨停格、路邊格、民營私人）與附近飯店／旅館／旅社／民宿**：

## 目錄結構
- `scripts/build-data.ts`、`scripts/pipeline.ts`：自動資料管線
  - 免金鑰下載 **交通部觀光署旅宿開放資料**（`hotel_C_f.json`，涵蓋全台合法飯店、旅館、旅社、民宿的電話、地址與經緯度座標）
  - 設定免費 `TDX_CLIENT_ID` / `TDX_CLIENT_SECRET` 後，自動補抓全台 21 縣市 **TDX 公有與民營大客車停車場**
  - 預先計算每個停車場半徑 2 公里內最近的 20 間旅宿、直線距離與步行時間，輸出至 `public/data/nearby.json`
- `data/curated/coach-lots-extra.json`：人工補漏的大客車停車場、臨停格、民營私人場、路邊格
- `data/curated/hotels-extra.json`：人工補漏的司機寄鋪與周邊飯店名單
- `public/index.html`：溫暖紙本水彩手帳前端頁面
- `.github/workflows/build-and-deploy.yml`：每天台灣時間 04:00 自動更新資料並部署到 GitHub Pages

## 快速啟動
```bash
npm install
cp .env.example .env   # 可選：填入免費申請的 TDX 金鑰以自動抓全台大客車停車場
npm run data           # 產出 public/data/{meta,lots,hotels,nearby}.json
```
