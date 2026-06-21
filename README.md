# 판교테크노밸리 vs 청라국제업무지구 비교분석

> 스마트시티 이론과 실제 기말 프로젝트 — 2026년 6월

**[→ 라이브 시스템 보기](https://YOOJUNSEO-ops.github.io/smartcity-final-exam/)**

판교테크노밸리(87.9ha)와 청라국제업무지구(35.5ha)의 토지이용·교통 접근성·인구사회 구조를 공공데이터로 비교하는 인터랙티브 분석 시스템입니다.

---

## 기능

| 탭 | 내용 |
|---|---|
| **공간 비교** | 건축물 주용도·용적률·용도지역·공시지가·OSM 도로망을 나란히 비교 |
| **접근성** | 핵심역 출발 다익스트라 등시간권 + 도보→지하철 복합 이동 원 + Convex Hull |
| **지표 분석** | 고용밀도·LUM·누적 노동시장 접근성·산업구조·직주비·버스밀도·OSM 도로밀도 10개 차트 |

---

## 사용 데이터 (§3-0 지정 데이터 포함)

| 데이터 | 출처 | 기준 시점 |
|---|---|---|
| 집계구 인구 | SGIS 통계지리정보서비스 | 2024년 |
| 집계구 종사자·사업체 | SGIS 전국사업체조사 | 2023년 |
| 건축물대장 (주용도·연면적·용적률) | 건축HUB 오픈데이터 | 2026년 6월 |
| 토지이용계획 (용도지역) | VWorld | 2026년 |
| 개별공시지가 | 국토교통부 부동산공시가격 알리미 | 2026년 |
| OSM 도로망 | OpenStreetMap, Overpass API | 2026년 6월 |
| 수도권 지하철 네트워크 | 수업 제공 subway_network.zip | 2026년 5월 |
| 버스정류소 | 경기도 BMS / 인천시 현황 | 2026년 2월 |

---

## 핵심 분석 방법

### 교통 접근성 — 두 모델 병행

**시각화 모델 (지도 원)**
업무지구 centroid에서 도보 → 지하철 복합 이동을 가정한 원형 버퍼.
- 판교: 중심 → 판교역 도보 13분(1.12km) 후 지하철 40km/h
- 청라: 중심 → 청라국제도시역 도보 30분(2.50km) 후 지하철 40km/h

**노동시장 잠재력 모델 (수치·차트)**
핵심역을 t=0으로 설정한 Dijkstra 탐색 × SGIS 집계구 공간 결합.

### LUM 지수 (토지이용 혼합도)

```
LUM = −Σ(pᵢ · ln(pᵢ)) / ln(n)   (n = 5 고정, 0~1 범위)
```

카테고리 수를 5로 고정해 두 지역 간 비교 가능성을 확보했습니다.
- 판교 LUM = **0.50** (업무 + 교육연구 혼합)
- 청라 LUM = **0.39** (업무 단일 기능 위주)

### OSM 도로망 밀도

Overpass API로 수집한 도로 선분을 Shapely로 경계 클리핑 후 Haversine 거리 합산.
- 판교: **0.340 km/ha** (29.92km / 87.87ha)
- 청라: **0.081 km/ha** (2.88km / 35.45ha)

---

## 로컬 실행

```bash
cd smartcity-final-exam
python -m http.server 8080
# http://localhost:8080 접속
```

GeoJSON을 fetch로 로드하므로 파일을 직접 더블클릭하면 CORS 오류가 발생합니다.

---

## 전처리 스크립트 재실행

```bash
# 건축물·필지·등시간권 전처리
python preprocessing/build_data.py

# OSM 도로망 재수집 및 GeoJSON 갱신
python fetch_osm.py

# 버스정류소 변환
python convert_bus.py
```

---

## 폴더 구조

```
smartcity-final-exam/
├── index.html              # 메인 시스템
├── css/style.css
├── js/main.js              # Leaflet·Turf.js·Chart.js 기반 시각화
├── data/
│   ├── summary.json        # 핵심 지표 요약
│   ├── boundary_*.geojson  # 구역계
│   ├── buildings_*.geojson # 건축물
│   ├── parcels_*.geojson   # 필지
│   ├── roads_*.geojson     # OSM 도로망 (클리핑됨)
│   ├── isochrone_*.geojson # 등시간권 (다익스트라 결과)
│   ├── stations_*.json     # 역별 도달 종사자·인구
│   └── bus_*.json          # 버스정류소
├── preprocessing/
│   └── build_data.py       # 데이터 전처리
├── fetch_osm.py            # OSM 도로 수집
├── convert_bus.py          # 버스정류소 변환
└── write_report.py         # 보고서 생성 (python-docx)
```

---

## 분석상 주의

- SGIS 데이터는 성남시 분당구·인천 서구 범위로 확보해 25분 이후 등시간권 수치가 과소 추정될 수 있습니다.
- 인구(2024)와 종사자(2023) 기준 연도 차이가 최대 1년 있으나 두 지역에 동일 기준 적용으로 상대 비교 타당성은 유지됩니다.
- OSM 자원봉사 특성상 소규모 내부 도로가 누락될 수 있습니다.

---

## 기술 스택

`Leaflet.js` · `Turf.js` · `Chart.js` · `Python` · `Shapely` · `python-docx`
