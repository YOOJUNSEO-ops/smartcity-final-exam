from __future__ import annotations

import heapq
import json
import math
from collections import defaultdict
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
CORE_STATIONS = {
    "pangyo": 824,
    "cheongna": 313,
}
REGION_AREAS = {
    "pangyo": 878_672.4,
    "cheongna": 354_532.5,
}
UNDVL_REGEX = r"나지|전|답|임야|공터|잡종지|주차장|도로|묘지|휴경"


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


def load_network():
    nodes = pd.read_csv(ROOT / "subway_network/network/nodes.tsv", sep="\t")
    links = pd.read_csv(ROOT / "subway_network/network/links.tsv", sep="\t")
    active_nodes = nodes[
        nodes["effective_begin"].fillna("").replace("", np.nan).fillna(nodes["begin"]) <= "2026-05-04"
    ].copy()
    active_ids = set(active_nodes["id"].astype(int))
    active_links = links[
        (links["begin"] <= "2026-05-04")
        & links["fromNode"].isin(active_ids)
        & links["toNode"].isin(active_ids)
    ]
    graph = defaultdict(list)
    for row in active_links.itertuples():
        graph[int(row.fromNode)].append((int(row.toNode), float(row.timeFT)))
        graph[int(row.toNode)].append((int(row.fromNode), float(row.timeTF)))
    return active_nodes, graph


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


def rebuild_land_stats(region, stats):
    parcels = gpd.read_file(DATA / f"parcels_{region}.geojson")
    area = REGION_AREAS[region]
    land_area = pd.to_numeric(parcels["대상지면적(㎡)"], errors="coerce").fillna(0)
    landuse_key = parcels["용도지역"].astype(str).str.strip().replace({"nan": "미분류", "": "미분류"})
    landuse = pd.DataFrame({"key": landuse_key, "area": land_area}).groupby("key", dropna=False)["area"].sum()
    landuse_pct = (landuse / max(landuse.sum(), 1) * 100).round(1).to_dict()
    undeveloped = (
        parcels.loc[
            parcels["이용상황"].astype(str).str.contains(UNDVL_REGEX, na=False),
            "대상지면적(㎡)",
        ]
        .fillna(0)
        .sum()
        / area
        * 100
    )

    stats["land"]["landuse_pct"] = {str(k): float(v) for k, v in landuse_pct.items()}
    stats["building"]["undeveloped_pct"] = round(float(undeveloped), 1)
    return stats


def main():
    nodes, graph = load_network()
    summary_path = DATA / "summary.json"
    summary = json.loads(summary_path.read_text(encoding="utf-8"))

    for region, source in CORE_STATIONS.items():
        stats_path = DATA / f"stats_{region}.json"
        stats = json.loads(stats_path.read_text(encoding="utf-8"))
        stats = rebuild_land_stats(region, stats)
        stations = station_catalog(nodes, graph, source)

        stats_path.write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8")
        (DATA / f"stations_{region}.json").write_text(
            json.dumps(stations, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        summary[region] = stats

    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Postprocessed outputs in", DATA)


if __name__ == "__main__":
    main()
