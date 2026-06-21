from __future__ import annotations

import csv
import heapq
import io
import json
import math
import zipfile
from collections import defaultdict
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from openpyxl import load_workbook
from shapely.geometry import MultiPoint
from shapely.ops import unary_union


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)

REGIONS = {
    "pangyo": {
        "label": "판교테크노밸리",
        "excel": ROOT / "판교_현황데이터.xlsx",
        "area_m2": 878_672.4,
        "station": {"name": "판교역", "line": "신분당선", "node_id": 824},
        "parcel_zips": [ROOT / "LSMD_CONT_LDREG_경기_성남시_분당구.zip"],
        "building_zip": ROOT / "AL_D010_41_20260609.zip",
        "census_boundary": ROOT / "bnd_oa_31023_2025_2Q.zip",
        "census_prefix": "31023",
        "color": "#2563eb",
    },
    "cheongna": {
        "label": "청라국제업무지구",
        "excel": ROOT / "청라_현황데이터.xlsx",
        "area_m2": 354_532.5,
        "station": {"name": "청라국제도시역", "line": "공항철도", "node_id": 313},
        "parcel_zips": [ROOT / "LSMD_CONT_LDREG_인천_서구.zip"],
        "building_zip": ROOT / "AL_D010_28_20260609.zip",
        "census_boundary": ROOT / "bnd_oa_23080_2025_2Q.zip",
        "census_prefix": "23080",
        "color": "#dc2626",
    },
}


def clean_value(value):
    if pd.isna(value):
        return None
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        return round(float(value), 4)
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def read_excel_sheets(path: Path):
    wb = load_workbook(path, read_only=True, data_only=True)
    result = []
    for ws in wb.worksheets[:2]:
        headers = list(next(ws.iter_rows(min_row=2, max_row=2, values_only=True)))
        rows = list(ws.iter_rows(min_row=3, values_only=True))
        result.append(pd.DataFrame(rows, columns=headers))
    return result


def normalize_pnu(series):
    return series.map(lambda x: str(x).split(".")[0].zfill(19) if pd.notna(x) else "")


def load_parcels(info, land_df):
    frames = []
    target = set(normalize_pnu(land_df["PNU"]))
    for path in info["parcel_zips"]:
        if not path.exists():
            continue
        frame = gpd.read_file(f"zip://{path.resolve()}")
        frame["PNU"] = normalize_pnu(frame["PNU"])
        frames.append(frame[frame["PNU"].isin(target)])
    parcels = pd.concat(frames, ignore_index=True) if frames else gpd.GeoDataFrame()
    parcels = gpd.GeoDataFrame(parcels, geometry="geometry", crs=frames[0].crs if frames else "EPSG:5186")
    land_df = land_df.copy()
    land_df["PNU"] = normalize_pnu(land_df["PNU"])
    keep = [
        "PNU", "통합주소", "지목", "소유자", "대장면적(㎡)", "대상지면적(㎡)",
        "개별공시지가(원)", "용도지역", "이용상황",
    ]
    parcels = parcels.merge(land_df[[c for c in keep if c in land_df]], on="PNU", how="left")
    parcels = parcels.to_crs(5186)
    return parcels


def approximate_boundary(parcels, expected_area):
    geom = unary_union(parcels.geometry)
    current = geom.area
    if current <= 0:
        return geom
    if current < expected_area * 0.96:
        radius = max(5, min(90, (expected_area - current) / max(geom.length, 1)))
        geom = geom.buffer(radius).buffer(-radius * 0.35)
    return geom


def load_buildings(info, building_df, boundary):
    target = set(normalize_pnu(building_df["PNU"]))
    bbox = tuple(gpd.GeoSeries([boundary], crs=5186).total_bounds)
    uri = f"zip://{info['building_zip'].resolve()}"
    layers = gpd.list_layers(uri)["name"].tolist()
    frames = []
    for layer in layers:
        part = gpd.read_file(uri, layer=layer, bbox=bbox, columns=["A2"])
        part["PNU"] = normalize_pnu(part["A2"])
        part = part[part["PNU"].isin(target)]
        if len(part):
            frames.append(part[["PNU", "geometry"]])
    if frames:
        shapes = gpd.GeoDataFrame(pd.concat(frames, ignore_index=True), crs=5186)
    else:
        shapes = gpd.GeoDataFrame(columns=["PNU", "geometry"], geometry="geometry", crs=5186)

    building_df = building_df.copy()
    building_df["PNU"] = normalize_pnu(building_df["PNU"])
    # A parcel may contain multiple building records and polygons. Pair by area order.
    result = []
    for pnu, rows in building_df.groupby("PNU", sort=False):
        geoms = shapes.loc[shapes["PNU"] == pnu, "geometry"].tolist()
        geoms.sort(key=lambda g: g.area, reverse=True)
        records = rows.to_dict("records")
        records.sort(key=lambda r: float(r.get("건축면적(㎡)") or 0), reverse=True)
        for idx, rec in enumerate(records):
            geom = geoms[idx] if idx < len(geoms) else None
            if geom is None and geoms:
                geom = geoms[0]
            if geom is None:
                continue
            rec["geometry"] = geom
            result.append(rec)
    buildings = gpd.GeoDataFrame(result, geometry="geometry", crs=5186)
    return buildings


def use_group(value):
    text = str(value or "")
    if "업무" in text:
        return "업무시설"
    if "근린생활" in text or "판매" in text or "문화" in text:
        return "근린생활시설"
    if "주택" in text or "공동주택" in text or "주거" in text:
        return "주거시설"
    if "교육" in text or "연구" in text:
        return "교육연구시설"
    return "기타"


def read_census_csv(name_contains):
    outer = ROOT / "_census_reqdoc_1781807403721.zip"
    with zipfile.ZipFile(outer) as z:
        name = next(n for n in z.namelist() if name_contains in n)
        rows = []
        with z.open(name) as raw:
            text = io.TextIOWrapper(raw, encoding="utf-8-sig")
            for year, code, item, value in csv.reader(text):
                if value not in ("", "N/A"):
                    rows.append((code, item, float(value)))
    frame = pd.DataFrame(rows, columns=["TOT_OA_CD", "item", "value"])
    # SGIS exports may repeat the same aggregate row in multiple internal
    # categories. Treat identical code/item observations as one statistic.
    return frame.groupby(["TOT_OA_CD", "item"], as_index=False)["value"].mean()


def census_for_region(info, boundary):
    code = info["census_prefix"]
    boundary_gdf = gpd.read_file(f"zip://{info['census_boundary'].resolve()}").to_crs(5186)
    pop = read_census_csv(f"{code}_2024년_인구총괄").query("item == 'to_in_001'")
    workers = read_census_csv(f"{code}_2023년_산업분류별(10차_대분류)_총괄종사자수").query("item == 'to_em_020'")
    businesses = read_census_csv(f"{code}_2023년_산업분류별(10차_대분류)_총괄사업체수").query("item == 'to_fa_010'")
    boundary_gdf = boundary_gdf.merge(pop[["TOT_OA_CD", "value"]].rename(columns={"value": "population"}), on="TOT_OA_CD", how="left")
    boundary_gdf = boundary_gdf.merge(workers[["TOT_OA_CD", "value"]].rename(columns={"value": "workers"}), on="TOT_OA_CD", how="left")
    boundary_gdf = boundary_gdf.merge(businesses[["TOT_OA_CD", "value"]].rename(columns={"value": "businesses"}), on="TOT_OA_CD", how="left")
    boundary_gdf[["population", "workers", "businesses"]] = boundary_gdf[["population", "workers", "businesses"]].fillna(0)
    boundary_gdf["source_area"] = boundary_gdf.geometry.area
    clipped = gpd.clip(boundary_gdf, gpd.GeoDataFrame(geometry=[boundary], crs=5186))
    clipped["weight"] = (clipped.geometry.area / clipped["source_area"]).clip(0, 1)
    totals = {
        key: round(float((clipped[key] * clipped["weight"]).sum()))
        for key in ["population", "workers", "businesses"]
    }
    return totals, boundary_gdf


def industry_for_region(info, boundary, census_gdf):
    prefix = info["census_prefix"]
    raw = read_census_csv(f"{prefix}_2023년_산업분류별(10차_대분류)_종사자수")
    pivot = raw.pivot_table(index="TOT_OA_CD", columns="item", values="value", aggfunc="sum", fill_value=0)
    geo = census_gdf.merge(pivot, on="TOT_OA_CD", how="left").fillna(0)
    geo["source_area"] = geo.geometry.area
    clipped = gpd.clip(geo, gpd.GeoDataFrame(geometry=[boundary], crs=5186))
    clipped["weight"] = (clipped.geometry.area / clipped["source_area"]).clip(0, 1)
    values = defaultdict(float)
    for col in pivot.columns:
        values[col] += float((clipped[col] * clipped["weight"]).sum())
    # Korean Standard Industrial Classification: C manufacturing, J information,
    # K finance, M professional/science; SGIS item suffixes follow section order.
    groups = {
        "정보통신": values.get("cp_bem_010", 0),
        "전문과학기술": values.get("cp_bem_013", 0),
        "금융보험": values.get("cp_bem_011", 0),
        "제조": values.get("cp_bem_003", 0),
    }
    total = sum(values.values())
    groups["기타"] = max(0, total - sum(groups.values()))
    return {k: round(v / total * 100, 1) if total else 0 for k, v in groups.items()}


def network_data():
    nodes = pd.read_csv(ROOT / "subway_network/network/nodes.tsv", sep="\t")
    links = pd.read_csv(ROOT / "subway_network/network/links.tsv", sep="\t")
    active_nodes = nodes[
        nodes["effective_begin"].fillna("").replace("", np.nan).fillna(nodes["begin"]) <= "2026-05-04"
    ].copy()
    ids = set(active_nodes["id"].astype(int))
    active_links = links[
        (links["begin"] <= "2026-05-04")
        & links["fromNode"].isin(ids)
        & links["toNode"].isin(ids)
    ]
    graph = defaultdict(list)
    for row in active_links.itertuples():
        graph[int(row.fromNode)].append((int(row.toNode), float(row.timeFT)))
        graph[int(row.toNode)].append((int(row.fromNode), float(row.timeTF)))
    return active_nodes, graph


def dijkstra(graph, source):
    dist = {source: 0.0}
    heap = [(0.0, source)]
    while heap:
        cost, node = heapq.heappop(heap)
        if cost != dist[node]:
            continue
        for nxt, weight in graph.get(node, []):
            new = cost + weight
            if new < dist.get(nxt, math.inf):
                dist[nxt] = new
                heapq.heappush(heap, (new, nxt))
    return dist


def make_isochrones(nodes, graph, source, local_census):
    distances = dijkstra(graph, source)
    points = nodes.set_index("id")[["lng", "lat"]]
    features = []
    curve = []
    census_4326 = local_census.to_crs(4326)
    for minutes in range(5, 61, 5):
        reached = [node for node, seconds in distances.items() if seconds <= minutes * 60 and node in points.index]
        geoms = [
            gpd.points_from_xy([points.loc[node, "lng"]], [points.loc[node, "lat"]], crs=4326)[0]
            for node in reached
        ]
        metric = gpd.GeoSeries(geoms, crs=4326).to_crs(5179)
        if len(metric) >= 3:
            hull = MultiPoint(metric.tolist()).convex_hull.buffer(4500).buffer(-2500)
        else:
            hull = unary_union(metric.tolist()).buffer(1200)
        hull4326 = gpd.GeoSeries([hull], crs=5179).to_crs(4326).iloc[0]
        clipped = gpd.clip(census_4326, gpd.GeoDataFrame(geometry=[hull4326], crs=4326))
        clipped_metric = clipped.to_crs(5179)
        weights = (clipped_metric.geometry.area / clipped["source_area"]).clip(0, 1)
        pop = round(float((clipped["population"] * weights).sum()))
        workers = round(float((clipped["workers"] * weights).sum()))
        curve.append({"minutes": minutes, "pop": pop, "workers": workers, "stations": len(reached)})
        features.append({
            "type": "Feature",
            "properties": curve[-1],
            "geometry": hull4326.__geo_interface__,
        })
    return {"type": "FeatureCollection", "features": features}, curve


def station_catalog(nodes, graph, source):
    distances = dijkstra(graph, source)
    frame = nodes.copy()
    frame["seconds"] = frame["id"].map(distances)
    frame = frame[frame["seconds"].notna()].copy()
    frame["minutes"] = frame["seconds"].map(lambda s: max(1, int(round(float(s) / 60.0))))
    frame = frame[frame["minutes"] > 0]
    grouped = []
    for statnm, rows in frame.groupby("statnm", sort=False):
        lines = sorted({str(v) for v in rows["linenm"].dropna() if str(v).strip()})
        grouped.append({
            "name": str(statnm),
            "lat": round(float(rows["lat"].mean()), 7),
            "lng": round(float(rows["lng"].mean()), 7),
            "minutes": int(rows["minutes"].min()),
            "lines": lines,
        })
    grouped.sort(key=lambda item: (item["minutes"], item["name"]))
    return grouped


def export_geojson(frame, path, columns):
    out = frame[[c for c in columns if c in frame.columns] + ["geometry"]].copy()
    for col in out.columns:
        if col != "geometry":
            out[col] = out[col].map(clean_value)
    out.to_crs(4326).to_file(path, driver="GeoJSON")


def weighted_average(df, column, weight_col):
    values = pd.to_numeric(df[column], errors="coerce")
    weights = pd.to_numeric(df[weight_col], errors="coerce")
    valid = values.notna() & weights.notna() & (weights > 0)
    return round(float(np.average(values[valid], weights=weights[valid])), 1) if valid.any() else None


def main():
    nodes, graph = network_data()
    summary = {}

    for region, info in REGIONS.items():
        land, building = read_excel_sheets(info["excel"])
        land["PNU"] = normalize_pnu(land["PNU"])
        building["PNU"] = normalize_pnu(building["PNU"])
        parcels = load_parcels(info, land)
        boundary = approximate_boundary(parcels, info["area_m2"])
        buildings = load_buildings(info, building, boundary)
        buildings["use_group"] = buildings["주용도"].map(use_group)

        boundary_gdf = gpd.GeoDataFrame(
            [{"region": region, "name": info["label"], "area_m2": info["area_m2"], "geometry": boundary}],
            crs=5186,
        )
        export_geojson(boundary_gdf, DATA / f"boundary_{region}.geojson", ["region", "name", "area_m2"])
        export_geojson(
            parcels,
            DATA / f"parcels_{region}.geojson",
            ["PNU", "통합주소", "지목", "소유자", "대장면적(㎡)", "대상지면적(㎡)", "개별공시지가(원)", "용도지역", "이용상황"],
        )
        export_geojson(
            buildings,
            DATA / f"buildings_{region}.geojson",
            ["PNU", "통합주소", "건물명", "동명칭", "주 부속 코드 명", "건축면적(㎡)", "건폐율(%)",
             "연면적(㎡)", "용적률산정연면적(㎡)", "용적률(%)", "주용도", "기타용도",
             "지상층수", "사용승인일", "use_group"],
        )

        census_totals, census_gdf = census_for_region(info, boundary)
        industry = industry_for_region(info, boundary, census_gdf)
        isojson, curve = make_isochrones(nodes, graph, info["station"]["node_id"], census_gdf)
        (DATA / f"isochrone_{region}.geojson").write_text(
            json.dumps(isojson, ensure_ascii=False), encoding="utf-8"
        )

        use_area = building.groupby(building["주용도"].map(use_group))["연면적(㎡)"].sum()
        use_pct = (use_area / use_area.sum() * 100).round(1).to_dict()
        land_area = pd.to_numeric(land["대상지면적(㎡)"], errors="coerce").fillna(0)
        landuse = land.assign(_area=land_area).groupby("용도지역", dropna=False)["_area"].sum()
        landuse_pct = (landuse / landuse.sum() * 100).round(1)
        landuse_pct = {("미분류" if pd.isna(k) else str(k)): float(v) for k, v in landuse_pct.items()}
        undeveloped = float(
            land.loc[land["이용상황"].astype(str).str.contains("나지|전|답|임야", na=False), "대상지면적(㎡)"]
            .fillna(0).sum() / info["area_m2"] * 100
        )
        residents = census_totals["population"]
        workers = census_totals["workers"]
        businesses = census_totals["businesses"]
        stats = {
            "meta": {
                "region": region,
                "label": info["label"],
                "area_ha": round(info["area_m2"] / 10000, 2),
                "core_station": f"{info['station']['line']} {info['station']['name']}",
                "node_id": info["station"]["node_id"],
                "data_date": "2026-06",
                "coverage_note": "구역 통계는 확보된 SGIS 시군구 범위와 대상지 경계를 결합한 추정치",
            },
            "building": {
                "total_count": int((building["주 부속 코드 명"] == "주건축물").sum()),
                "all_count": int(len(building)),
                "use_pct": use_pct,
                "avg_far": weighted_average(building, "용적률(%)", "연면적(㎡)"),
                "avg_bcr": weighted_average(building, "건폐율(%)", "건축면적(㎡)"),
                "undeveloped_pct": round(undeveloped, 1),
            },
            "land": {
                "parcel_count": int(len(land)),
                "landuse_pct": landuse_pct,
                "avg_land_price": round(float(pd.to_numeric(land["개별공시지가(원)"], errors="coerce").mean())),
            },
            "socio": {
                "workers": workers,
                "workers_per_ha": round(workers / (info["area_m2"] / 10000), 1),
                "businesses": businesses,
                "businesses_per_ha": round(businesses / (info["area_m2"] / 10000), 1),
                "residents": residents,
                "job_housing_ratio": round(workers / residents, 2) if residents else None,
                "industry": industry,
            },
            "transport": {"isochrone": curve},
        }
        (DATA / f"stats_{region}.json").write_text(
            json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        summary[region] = stats

    (DATA / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Generated web data in", DATA)


if __name__ == "__main__":
    main()
