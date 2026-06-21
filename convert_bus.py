import csv, json, math, sys

# ── 청라 (인천 서구, lat 37.541~37.571, lng 126.607~126.643) ──────────────────
cheongna = []
with open(r"인천광역시_시내버스 정류소 현황_20260228.csv", encoding="cp949") as f:
    for row in csv.DictReader(f):
        try:
            # 컬럼명이 바뀜: '위도'=lng, '경도'=lat
            lat = float(row["경도"])
            lng = float(row["위도"])
        except ValueError:
            continue
        # 청라국제업무지구 중심(37.533, 126.628) 기준 약 1.5km 반경
        if 37.520 <= lat <= 37.565 and 126.610 <= lng <= 126.648:
            cheongna.append({"name": row["정류소 명"].strip(), "lat": round(lat, 7), "lng": round(lng, 7)})

# 이름 기준 중복 제거
seen = set()
cheongna_u = []
for s in sorted(cheongna, key=lambda x: x["name"]):
    if s["name"] not in seen:
        seen.add(s["name"])
        cheongna_u.append(s)

# ── 판교 (경기도 성남 분당구, GPS 또는 TM 좌표) ──────────────────────────────
def dm_to_dd(v):
    """DDMM.MMMM → decimal degrees"""
    deg = int(v / 100)
    return deg + (v - deg * 100) / 60

def tm_to_wgs84(y_east, x_north):
    """Korea Central TM (old Bessel) approx: FE=200000, FN=500000, CM=127°E, lat0=38°N"""
    lat = 38.0 - (500000 - x_north) / 111320
    cos_lat = math.cos(math.radians(lat))
    lng = 127.0 + (y_east - 200000) / (111320 * cos_lat)
    return round(lat, 6), round(lng, 6)

pangyo = []
with open(r"경기도_BMS정류소정보.csv", encoding="cp949") as f:
    for row in csv.DictReader(f):
        name = row.get("정류장명", "").strip()
        gpsx = row.get("GPSX좌표", "").strip()
        gpsy = row.get("GPSY좌표", "").strip()
        if gpsx and gpsy:
            try:
                lng = dm_to_dd(float(gpsx))
                lat = dm_to_dd(float(gpsy))
                if 37.380 <= lat <= 37.415 and 127.095 <= lng <= 127.130:
                    pangyo.append({"name": name, "lat": round(lat, 7), "lng": round(lng, 7)})
                    continue
            except ValueError:
                pass
        # TM fallback
        try:
            y = float(row.get("Y좌표", 0))
            x = float(row.get("X좌표", 0))
            if 207500 <= y <= 214500 and 429500 <= x <= 436500:
                lat, lng = tm_to_wgs84(y, x)
                pangyo.append({"name": name, "lat": lat, "lng": lng})
        except ValueError:
            pass

seen2 = set()
pangyo_u = []
for s in sorted(pangyo, key=lambda x: x["name"]):
    if s["name"] not in seen2:
        seen2.add(s["name"])
        pangyo_u.append(s)

with open(r"data/bus_cheongna.json", "w", encoding="utf-8") as f:
    json.dump(cheongna_u, f, ensure_ascii=False, indent=2)
with open(r"data/bus_pangyo.json", "w", encoding="utf-8") as f:
    json.dump(pangyo_u, f, ensure_ascii=False, indent=2)

print(f"청라 버스 정류소: {len(cheongna_u)}개")
print(f"판교 버스 정류소: {len(pangyo_u)}개")
