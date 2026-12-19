import fs from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const CURATED_DIR = path.join(ROOT, "data/curated");
const OUT_DIR = path.join(ROOT, "public/data");

// 交通部觀光署開放資料（免金鑰）：全台合法飯店、旅館、旅社、民宿
const TOURISM_HOTEL_URL = "https://media.taiwan.net.tw/XMLReleaseALL_public/hotel_C_f.json";

export interface CoachLot {
  id: string;
  name: string;
  region: "north" | "central" | "south" | "east" | "islands";
  city: string;
  addr: string;
  lat: number;
  lng: number;
  slots?: string;
  hours?: string;
  fee?: string;
  phone?: string;
  category: "curb" | "roadside" | "private" | "scenic" | "overnight" | "transit";
  ownership?: "公有" | "民營" | "路邊" | "自訂";
  source: string;
}

export interface StayPlace {
  id: string;
  name: string;
  kind: "飯店" | "旅館" | "旅社" | "民宿" | "寄鋪";
  city?: string;
  addr: string;
  phone: string;
  lat: number;
  lng: number;
  source: string;
}

export interface NearbyRef {
  id: string;
  distanceM: number;
  walkMin: number;
}

function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function guessKind(name: string, rawClass = ""): StayPlace["kind"] {
  const s = `${name} ${rawClass}`;
  if (s.includes("寄鋪")) return "寄鋪";
  if (s.includes("民宿")) return "民宿";
  if (s.includes("旅社") || s.includes("賓館")) return "旅社";
  if (s.includes("飯店") || s.includes("酒店")) return "飯店";
  return "旅館";
}

function guessRegion(city: string): CoachLot["region"] {
  if (/金門|澎湖|連江|馬祖/.test(city)) return "islands";
  if (/宜蘭|花蓮|臺東|台東/.test(city)) return "east";
  if (/臺南|台南|高雄|屏東/.test(city)) return "south";
  if (/臺中|台中|彰化|南投|雲林|嘉義/.test(city)) return "central";
  return "north";
}

async function readJsonSafe<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function fetchTourismHotels(): Promise<StayPlace[]> {
  const res = await fetch(TOURISM_HOTEL_URL);
  if (!res.ok) throw new Error(`下載觀光署旅宿資料失敗 HTTP ${res.status}`);
  const data = (await res.json()) as {
    XML_Head?: { Infos?: { Info?: Array<Record<string, unknown>> } };
  };
  const rows = data?.XML_Head?.Infos?.Info ?? [];
  const out: StayPlace[] = [];
  for (const r of rows) {
    const lat = Number(r.Py);
    const lng = Number(r.Px);
    const name = String(r.Name ?? "").trim();
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push({
      id: `gov-${String(r.Id ?? out.length)}`,
      name,
      kind: guessKind(name, String(r.Class ?? "")),
      city: String(r.Region ?? "").trim(),
      addr: String(r.Add ?? "").trim(),
      phone: String(r.Tel ?? "").trim(),
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      source: "交通部觀光署旅宿開放資料"
    });
  }
  return out;
}

async function fetchTdxToken(id: string, secret: string): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: id,
    client_secret: secret
  });
  const res = await fetch(
    "https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    }
  );
  if (!res.ok) throw new Error(`TDX Token 取得失敗 HTTP ${res.status}`);
  const json = (await res.json()) as { access_token: string };
  return json.access_token;
}

async function fetchTdxCoachLots(token: string, cities: string[]): Promise<CoachLot[]> {
  const lots: CoachLot[] = [];
  for (const city of cities) {
    const url = `https://tdx.transportdata.tw/api/basic/v1/Parking/OffStreet/CarPark/City/${city}?$format=JSON`;
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) continue;
      const payload = (await res.json()) as {
        CarParks?: Array<Record<string, any>>;
      };
      for (const p of payload.CarParks ?? []) {
        const desc = `${p?.CarParkName?.Zh_tw ?? ""} ${p?.Description ?? ""} ${p?.FareDescription ?? ""}`;
        // 僅篩選明確標注大客車／遊覽車之停車場
        if (!/大客車|遊覽車|大型車/.test(desc)) continue;
        const lat = Number(p?.CarParkPosition?.PositionLat);
        const lng = Number(p?.CarParkPosition?.PositionLon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const regionLabel = String(p?.City ?? city);
        const isPrivate = Number(p?.CarParkType) === 2 || /民營|嘟嘟房|歐特儀|俥亭|城市車旅/.test(desc);
        lots.push({
          id: `tdx-${city}-${String(p?.CarParkID ?? lots.length)}`,
          name: String(p?.CarParkName?.Zh_tw ?? "未命名停車場").trim(),
          region: guessRegion(regionLabel),
          city: regionLabel,
          addr: String(p?.Address ?? "").trim(),
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          fee: String(p?.FareDescription ?? "依現場公告").trim(),
          phone: String(p?.Telephone ?? "").trim(),
          category: isPrivate ? "private" : "scenic",
          ownership: isPrivate ? "民營" : "公有",
          source: `TDX 停車場開放資料 (${city})`
        });
      }
    } catch {
      // 單一縣市失敗不中斷整體管線
    }
  }
  return lots;
}

export async function buildAll(opts: { offline?: boolean } = {}) {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const radiusM = Number(process.env.NEARBY_RADIUS_M || 2000);

  // 1. 讀取人工整理／補漏資料（等同原專案 data/curated/）
  const curatedLots = await readJsonSafe<CoachLot[]>(
    path.join(CURATED_DIR, "coach-lots-extra.json"),
    []
  );
  const curatedHotels = await readJsonSafe<StayPlace[]>(
    path.join(CURATED_DIR, "hotels-extra.json"),
    []
  );

  let lots: CoachLot[] = [...curatedLots];
  let hotels: StayPlace[] = [...curatedHotels];

  // 2. 下載交通部觀光署全台旅宿（飯店、旅館、旅社、民宿）
  if (!opts.offline) {
    try {
      const govHotels = await fetchTourismHotels();
      hotels = [...curatedHotels, ...govHotels];
    } catch (e) {
      console.warn("觀光署旅宿下載失敗，僅使用 curated 資料：", (e as Error).message);
    }

    // 3. 若有設定 TDX 金鑰，自動補抓各縣市大客車路外停車場（含公有與民營）
    const tid = process.env.TDX_CLIENT_ID;
    const tsec = process.env.TDX_CLIENT_SECRET;
    if (tid && tsec) {
      try {
        const token = await fetchTdxToken(tid, tsec);
        const cities = [
          "Taipei", "NewTaipei", "Taoyuan", "Taichung", "Tainan", "Kaohsiung",
          "Keelung", "Hsinchu", "HsinchuCounty", "MiaoliCounty", "ChanghuaCounty",
          "NantouCounty", "YunlinCounty", "ChiayiCounty", "Chiayi", "PingtungCounty",
          "YilanCounty", "HualienCounty", "TaitungCounty", "KinmenCounty", "PenghuCounty"
        ];
        const tdxLots = await fetchTdxCoachLots(token, cities);
        lots = [...curatedLots, ...tdxLots];
      } catch (e) {
        console.warn("TDX 停車場下載失敗，僅使用 curated 資料：", (e as Error).message);
      }
    }
  }

  // 4. 預先計算每個停車場 radiusM 公尺內的附近飯店／旅館／旅社／民宿（等同 nearby.json）
  const nearby: Record<string, NearbyRef[]> = {};
  for (const lot of lots) {
    const hits: NearbyRef[] = [];
    for (const h of hotels) {
      const d = haversineM(lot.lat, lot.lng, h.lat, h.lng);
      if (d <= radiusM) {
        hits.push({
          id: h.id,
          distanceM: d,
          walkMin: Math.max(1, Math.round(d / 70))
        });
      }
    }
    hits.sort((a, b) => a.distanceM - b.distanceM);
    nearby[lot.id] = hits.slice(0, 20);
  }

  const meta = {
    builtAt: new Date().toISOString(),
    radiusM,
    lotCount: lots.length,
    hotelCount: hotels.length,
    sources: [
      "交通部觀光署旅宿開放資料 (飯店/旅館/旅社/民宿)",
      "TDX 公共運輸開放資料 (公有/民營大客車停車場)",
      "data/curated/ 人工補漏與司機寄鋪名單"
    ]
  };

  await fs.writeFile(path.join(OUT_DIR, "meta.json"), JSON.stringify(meta, null, 2));
  await fs.writeFile(path.join(OUT_DIR, "lots.json"), JSON.stringify(lots));
  await fs.writeFile(path.join(OUT_DIR, "hotels.json"), JSON.stringify(hotels));
  await fs.writeFile(path.join(OUT_DIR, "nearby.json"), JSON.stringify(nearby));

  return meta;
}
