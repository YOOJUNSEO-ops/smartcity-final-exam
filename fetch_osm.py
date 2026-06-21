# -*- coding: utf-8 -*-
"""OSM 도로망 데이터 수집 및 구역 내 도로연장 밀도 계산"""
import requests, json, math, sys
from shapely.geometry import shape, LineString, MultiLineString, mapping
from shapely.ops import unary_union
sys.stdout.reconfigure(encoding='utf-8')

URL = 'https://overpass-api.de/api/interpreter'
HEADERS = {'User-Agent': 'SmartCityProject/1.0 (academic)'}

def haversine(lat1, lon1, lat2, lon2):
    R = 6371000
    f1, f2 = math.radians(lat1), math.radians(lat2)
    df = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(df/2)**2 + math.cos(f1)*math.cos(f2)*math.sin(dl/2)**2
    return R * 2 * math.asin(math.sqrt(a))

def road_km_in_boundary(osm_data, boundary_geom):
    """구역 경계 내 도로 총연장(km) 계산"""
    total = 0
    for el in osm_data.get('elements', []):
        coords = el.get('geometry', [])
        if len(coords) < 2:
            continue
        # LineString으로 변환 (lng, lat 순서)
        line = LineString([(c['lon'], c['lat']) for c in coords])
        # 경계와 교차하는 부분만
        try:
            clipped = line.intersection(boundary_geom)
        except Exception:
            continue
        if clipped.is_empty:
            continue
        # 교차된 선분 길이 계산
        for seg in (clipped.geoms if hasattr(clipped, 'geoms') else [clipped]):
            pts = list(seg.coords) if hasattr(seg, 'coords') else []
            for i in range(len(pts)-1):
                total += haversine(pts[i][1], pts[i][0], pts[i+1][1], pts[i+1][0])
    return total / 1000

def road_geojson(osm_data, boundary_geom):
    """경계 내 도로 클리핑 결과를 GeoJSON FeatureCollection으로 반환"""
    features = []
    for el in osm_data.get('elements', []):
        coords = el.get('geometry', [])
        if len(coords) < 2:
            continue
        hw = el.get('tags', {}).get('highway', 'unclassified')
        line = LineString([(c['lon'], c['lat']) for c in coords])
        try:
            clipped = line.intersection(boundary_geom)
        except Exception:
            continue
        if clipped.is_empty:
            continue
        # LineString / MultiLineString 만 처리
        if clipped.geom_type not in ('LineString', 'MultiLineString'):
            continue
        features.append({
            "type": "Feature",
            "properties": {"highway": hw},
            "geometry": mapping(clipped)
        })
    return {"type": "FeatureCollection", "features": features}

def highway_types(data):
    counts = {}
    for el in data.get('elements', []):
        t = el.get('tags', {}).get('highway', 'unknown')
        counts[t] = counts.get(t, 0) + 1
    return sorted(counts.items(), key=lambda x: -x[1])[:8]

# 경계 GeoJSON 로드
with open(r'data/boundary_pangyo.geojson', encoding='utf-8') as f:
    bp = json.load(f)
with open(r'data/boundary_cheongna.geojson', encoding='utf-8') as f:
    bc = json.load(f)

def geojson_to_shape(fc):
    geoms = [shape(feat['geometry']) for feat in fc['features'] if feat.get('geometry')]
    return unary_union(geoms)

p_boundary = geojson_to_shape(bp)
c_boundary = geojson_to_shape(bc)

# Overpass 쿼리 (bounding box 기반, 이후 경계로 클리핑)
q_pangyo = "[out:json][timeout:40];(way[\"highway\"](37.385,127.097,37.408,127.125););out geom;"
q_cheongna = "[out:json][timeout:40];(way[\"highway\"](37.520,126.608,37.566,126.650););out geom;"

print("판교 OSM 도로 쿼리 중 (Overpass API)...")
rp = requests.get(URL, params={'data': q_pangyo}, headers=HEADERS, timeout=60)
dp = rp.json()
pkm = road_km_in_boundary(dp, p_boundary)
print(f"  OSM 요소: {len(dp.get('elements',[]))}개 → 경계 내 {pkm:.2f}km")
print(f"  도로 유형별: {highway_types(dp)}")

print("청라 OSM 도로 쿼리 중 (Overpass API)...")
rc = requests.get(URL, params={'data': q_cheongna}, headers=HEADERS, timeout=60)
dc = rc.json()
ckm = road_km_in_boundary(dc, c_boundary)
print(f"  OSM 요소: {len(dc.get('elements',[]))}개 → 경계 내 {ckm:.2f}km")
print(f"  도로 유형별: {highway_types(dc)}")

p_area = 87.87
c_area = 35.45
p_dens = round(pkm / p_area, 3)
c_dens = round(ckm / c_area, 3)
print(f"\n판교 도로밀도: {p_dens}km/ha  ({pkm:.2f}km / {p_area}ha)")
print(f"청라 도로밀도: {c_dens}km/ha  ({ckm:.2f}km / {c_area}ha)")

# summary.json 업데이트
with open(r'data/summary.json', encoding='utf-8') as f:
    summary = json.load(f)

summary['pangyo']['transport']['road_density_km_per_ha'] = p_dens
summary['pangyo']['transport']['road_total_km'] = round(pkm, 2)
summary['cheongna']['transport']['road_density_km_per_ha'] = c_dens
summary['cheongna']['transport']['road_total_km'] = round(ckm, 2)

with open(r'data/summary.json', 'w', encoding='utf-8') as f:
    json.dump(summary, f, ensure_ascii=False, indent=2)

# 도로망 GeoJSON 저장 (지도 시각화용)
p_geo = road_geojson(dp, p_boundary)
c_geo = road_geojson(dc, c_boundary)
with open(r'data/roads_pangyo.geojson', 'w', encoding='utf-8') as f:
    json.dump(p_geo, f, ensure_ascii=False)
with open(r'data/roads_cheongna.geojson', 'w', encoding='utf-8') as f:
    json.dump(c_geo, f, ensure_ascii=False)
print(f"roads_pangyo.geojson: {len(p_geo['features'])}개 피처")
print(f"roads_cheongna.geojson: {len(c_geo['features'])}개 피처")
print("\nsummary.json + roads GeoJSON 업데이트 완료")
