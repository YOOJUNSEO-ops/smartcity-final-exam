const PATHS = {
  summary: "data/summary.json",
  stations: {
    pangyo: "data/stations_pangyo.json",
    cheongna: "data/stations_cheongna.json"
  },
  bus: {
    pangyo: "data/bus_pangyo.json",
    cheongna: "data/bus_cheongna.json"
  },
  pangyo: {
    boundary: "data/boundary_pangyo.geojson",
    parcels: "data/parcels_pangyo.geojson",
    buildings: "data/buildings_pangyo.geojson",
    isochrone: "data/isochrone_pangyo.geojson"
  },
  cheongna: {
    boundary: "data/boundary_cheongna.geojson",
    parcels: "data/parcels_cheongna.geojson",
    buildings: "data/buildings_cheongna.geojson",
    isochrone: "data/isochrone_cheongna.geojson"
  },
  roads: {
    pangyo: "data/roads_pangyo.geojson",
    cheongna: "data/roads_cheongna.geojson"
  }
};

const COLORS = {
  pangyo: "#2563eb",
  cheongna: "#dc3f37",
  "업무시설": "#2563eb",
  "근린생활시설": "#f4a62a",
  "주거시설": "#2ca66f",
  "교육연구시설": "#8657c8",
  "기타": "#93a0b0",
  "미분류": "#dce2e8"
};

const LANDUSE_COLORS = {
  "준주거지역": "#f59e0b",
  "자연녹지지역": "#22c55e",
  "보전녹지지역": "#16a34a",
  "중심상업지역": "#ef4444",
  "제3종일반주거지역": "#f97316",
  "가축사육제한구역": "#a3a3a3",
  "국ㆍ공유지(도로·공원 등)": "#94a3b8",
  "미분류": "#cbd5e1"
};

const state = { data: {}, maps: {}, layers: {}, charts: [], center: {} };
const number = new Intl.NumberFormat("ko-KR");
const compact = new Intl.NumberFormat("ko-KR", { notation: "compact", maximumFractionDigits: 1 });

const ACCESS_WALK = {
  pangyo: { km: 1.12, mins: 13 },
  cheongna: { km: 2.50, mins: 30 }
};

function perHa(value, areaHa) {
  if (!areaHa) return 0;
  return Number(value || 0) / areaHa;
}

function fmt(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return number.format(Number(value).toFixed(digits));
}

async function loadData() {
  const requests = [fetch(PATHS.summary).then(r => r.json())];
  for (const region of ["pangyo", "cheongna"]) {
    for (const type of ["boundary", "parcels", "buildings", "isochrone"]) {
      requests.push(fetch(PATHS[region][type]).then(r => r.json()));
    }
  }
  requests.push(fetch(PATHS.stations.pangyo).then(r => r.json()).catch(() => []));
  requests.push(fetch(PATHS.stations.cheongna).then(r => r.json()).catch(() => []));
  requests.push(fetch(PATHS.bus.pangyo).then(r => r.json()).catch(() => []));
  requests.push(fetch(PATHS.bus.cheongna).then(r => r.json()).catch(() => []));
  requests.push(fetch(PATHS.roads.pangyo).then(r => r.json()).catch(() => ({ type: "FeatureCollection", features: [] })));
  requests.push(fetch(PATHS.roads.cheongna).then(r => r.json()).catch(() => ({ type: "FeatureCollection", features: [] })));
  const [summary, pb, pp, pbu, pi, cb, cp, cbu, ci, sp, sc, bp, bc, rp, rc] = await Promise.all(requests);
  state.data = {
    summary,
    pangyo: { boundary: pb, parcels: pp, buildings: pbu, isochrone: pi },
    cheongna: { boundary: cb, parcels: cp, buildings: cbu, isochrone: ci },
    stations: { pangyo: sp, cheongna: sc },
    bus: { pangyo: bp, cheongna: bc },
    roads: { pangyo: rp, cheongna: rc }
  };
}

function baseMap(id) {
  const map = L.map(id, { zoomControl: false, attributionControl: true });
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(map);
  return map;
}

function formatValue(value, unit = "") {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${number.format(value)}${unit}`;
}

function popupBuilding(props) {
  return `<strong>${props["건물명"] || props["통합주소"] || "건축물"}</strong>
    <div class="popup-grid">
      주용도 <b>${props["주용도"] || "—"}</b><br>
      연면적 <b>${formatValue(props["연면적(㎡)"], "㎡")}</b><br>
      용적률 <b>${formatValue(props["용적률(%)"], "%")}</b><br>
      건폐율 <b>${formatValue(props["건폐율(%)"], "%")}</b><br>
      지상층 <b>${formatValue(props["지상층수"], "층")}</b><br>
      사용승인 <b>${String(props["사용승인일"] || "—").slice(0, 4)}</b>
    </div>`;
}

function popupParcel(props) {
  return `<strong>${props["통합주소"] || props.PNU}</strong>
    <div class="popup-grid">
      지목 <b>${props["지목"] || "—"}</b><br>
      용도지역 <b>${props["용도지역"] || "미분류"}</b><br>
      대상지면적 <b>${formatValue(props["대상지면적(㎡)"], "㎡")}</b><br>
      공시지가 <b>${formatValue(props["개별공시지가(원)"], "원/㎡")}</b>
    </div>`;
}

function farColor(value) {
  const v = Number(value || 0);
  if (v >= 600) return "#172d64";
  if (v >= 400) return "#2859a6";
  if (v >= 250) return "#4e83d1";
  if (v >= 100) return "#91b5e2";
  return "#d7e5f4";
}

function priceColor(value) {
  const v = Number(value || 0);
  if (v >= 5_000_000) return "#7d1d3f";
  if (v >= 4_000_000) return "#b33a50";
  if (v >= 3_000_000) return "#dc6e68";
  if (v >= 2_000_000) return "#eca88d";
  return "#f4d8c3";
}

function landColor(value) {
  const text = String(value || "");
  if (text.includes("상업")) return "#dc3f37";
  if (text.includes("주거")) return "#f1a53a";
  if (text.includes("녹지")) return "#48a976";
  return "#c7ced7";
}

function layerConfig(mode, feature) {
  const p = feature.properties;
  if (mode === "building") return { color: "#fff", weight: 0.45, fillColor: COLORS[p.use_group] || COLORS.기타, fillOpacity: 0.86 };
  if (mode === "far") return { color: "#fff", weight: 0.45, fillColor: farColor(p["용적률(%)"]), fillOpacity: 0.88 };
  if (mode === "landuse") return { color: "#fff", weight: 0.55, fillColor: landColor(p["용도지역"]), fillOpacity: 0.78 };
  return { color: "#fff", weight: 0.55, fillColor: priceColor(p["개별공시지가(원)"]), fillOpacity: 0.82 };
}

function legendFor(mode) {
  const legends = {
    building: [["업무시설", COLORS.업무시설], ["근린생활", COLORS.근린생활시설], ["주거", COLORS.주거시설], ["교육연구", COLORS.교육연구시설], ["기타", COLORS.기타]],
    far: [["100% 미만", "#d7e5f4"], ["100–250%", "#91b5e2"], ["250–400%", "#4e83d1"], ["400–600%", "#2859a6"], ["600% 이상", "#172d64"]],
    landuse: [["상업지역", "#dc3f37"], ["주거지역", "#f1a53a"], ["녹지지역", "#48a976"], ["미분류", "#c7ced7"]],
    price: [["200만원 미만", "#f4d8c3"], ["200–300만원", "#eca88d"], ["300–400만원", "#dc6e68"], ["400–500만원", "#b33a50"], ["500만원 이상", "#7d1d3f"]],
    roads: [["간선(primary)", "#334155"], ["집산(secondary)", "#475569"], ["이면(residential)", "#94a3b8"], ["보행로·자전거", "#4caf50"]]
  };
  document.querySelector("#map-legend").innerHTML = (legends[mode] || []).map(([label, color]) => `<span><i style="background:${color}"></i>${label}</span>`).join("");
}

const ROAD_WEIGHT = {
  motorway: 3.5, trunk: 3.5, primary: 3, secondary: 2.5,
  tertiary: 2, residential: 1.5, service: 1.2,
  footway: 0.9, cycleway: 0.9, path: 0.9, steps: 0.7
};
const ROAD_COLOR = {
  motorway: "#1e3a5f", trunk: "#1e3a5f", primary: "#334155",
  secondary: "#475569", tertiary: "#64748b", residential: "#94a3b8",
  service: "#94a3b8", footway: "#b0bec5", cycleway: "#4caf50",
  path: "#b0bec5", steps: "#b0bec5"
};

function drawRegionLayer(region, mode) {
  const map = state.maps[`map-${region}`];
  if (state.layers[`main-${region}`]) map.removeLayer(state.layers[`main-${region}`]);

  if (mode === "roads") {
    state.layers[`main-${region}`] = L.geoJSON(state.data.roads[region], {
      style: f => {
        const hw = f.properties?.highway || "unclassified";
        return { color: ROAD_COLOR[hw] || "#94a3b8", weight: ROAD_WEIGHT[hw] || 1.2, opacity: 0.85, fill: false };
      },
      onEachFeature: (f, layer) => {
        const hw = f.properties?.highway || "—";
        layer.bindTooltip(`도로 유형: ${hw}`, { sticky: true });
      }
    }).addTo(map);
    return;
  }

  const source = mode === "building" || mode === "far" ? state.data[region].buildings : state.data[region].parcels;
  state.layers[`main-${region}`] = L.geoJSON(source, {
    style: feature => layerConfig(mode, feature),
    onEachFeature: (feature, layer) => layer.bindPopup(
      mode === "building" || mode === "far" ? popupBuilding(feature.properties) : popupParcel(feature.properties)
    )
  }).addTo(map);
}

function initComparisonMaps() {
  for (const region of ["pangyo", "cheongna"]) {
    const map = baseMap(`map-${region}`);
    state.maps[`map-${region}`] = map;
    const boundary = L.geoJSON(state.data[region].boundary, {
      style: { color: COLORS[region], weight: 3, fill: false, dashArray: "7 5" }
    }).addTo(map);
    map.fitBounds(boundary.getBounds(), { padding: [18, 18] });
    const station = region === "pangyo" ? [37.394569, 127.111157] : [37.556485, 126.624645];
    L.circleMarker(station, { radius: 7, color: "#fff", weight: 2, fillColor: COLORS[region], fillOpacity: 1 })
      .bindTooltip(region === "pangyo" ? "신분당선 판교역" : "공항철도 청라국제도시역", { permanent: false })
      .addTo(map);
    drawRegionLayer(region, "building");
  }
  legendFor("building");
  document.querySelector("#layer-select").addEventListener("change", event => {
    for (const region of ["pangyo", "cheongna"]) drawRegionLayer(region, event.target.value);
    legendFor(event.target.value);
  });
}

function boundaryCenter(region) {
  const features = state.data[region].boundary.features.filter(f => f.geometry);
  let merged = features[0];
  for (let i = 1; i < features.length; i++) {
    try { merged = turf.union(merged, features[i]); } catch {}
  }
  const c = turf.centroid(merged).geometry.coordinates;
  return { lat: c[1], lng: c[0] };
}

function countBusInAccessCircle(region, circle) {
  const stops = state.data.bus?.[region] || [];
  return stops.filter(stop => {
    try {
      return turf.booleanPointInPolygon(turf.point([stop.lng, stop.lat]), circle);
    } catch {
      return false;
    }
  });
}

function reachableStations(region, transitMins) {
  return (state.data.stations?.[region] || []).filter(s => s.minutes <= transitMins);
}

function interpolateIso(region, minutes) {
  const feature = state.data[region].isochrone.features.find(f => f.properties.minutes === minutes);
  if (feature) return feature.properties;
  const curve = state.data[region].isochrone.features.map(f => f.properties).sort((a, b) => a.minutes - b.minutes);
  const prev = curve.filter(d => d.minutes < minutes).pop();
  const next = curve.find(d => d.minutes > minutes);
  if (!prev || !next) return curve[curve.length - 1] || { pop: 0, workers: 0, stations: 0 };
  const t = (minutes - prev.minutes) / (next.minutes - prev.minutes);
  return {
    minutes,
    pop: Math.round(prev.pop + (next.pop - prev.pop) * t),
    workers: Math.round(prev.workers + (next.workers - prev.workers) * t),
    stations: Math.round(prev.stations + (next.stations - prev.stations) * t)
  };
}

function accessibilityIndex(stats, stationCount, busCount, lineCount) {
  const base = stats.pop / 10000 + stats.workers / 10000;
  // 노선 다양성을 더 크게 반영해 환승 가능성이 높은 지역이 점수에서 드러나도록 조정
  return Math.round(base + stationCount * 1.5 + busCount * 0.1 + lineCount * 3.0);
}

function initAccessMaps() {
  for (const region of ["pangyo", "cheongna"]) {
    const map = baseMap(`access-${region}`);
    state.maps[`access-${region}`] = map;
    map.createPane("busPane");
    map.getPane("busPane").style.zIndex = 420;
    map.createPane("stationPane");
    map.getPane("stationPane").style.zIndex = 450;

    const center = boundaryCenter(region);
    state.center[region] = center;
    const areaLabel = region === "pangyo" ? "판교테크노밸리 중심" : "청라국제업무지구 중심";
    const stationCoord = region === "pangyo" ? [37.394569, 127.111157] : [37.556485, 126.624645];
    const stationName = region === "pangyo" ? "판교역(신분당선)" : "청라국제도시역(공항철도)";

    L.polyline([[center.lat, center.lng], stationCoord], {
      color: COLORS[region], weight: 1.5, dashArray: "5 5", opacity: 0.55
    }).addTo(map);

    L.circleMarker(stationCoord, {
      radius: 6, color: "#fff", weight: 2,
      fillColor: COLORS[region], fillOpacity: 0.7,
      pane: "stationPane"
    }).bindTooltip(`${stationName}<br><small>기준역</small>`, { direction: "top" }).addTo(map);

    L.circleMarker([center.lat, center.lng], {
      radius: 11, color: "#fff", weight: 2.5,
      fillColor: COLORS[region], fillOpacity: 1,
      pane: "stationPane"
    }).bindTooltip(areaLabel, { permanent: true, direction: "top", offset: [0, -14] }).addTo(map);

    const fc = state.data[region].boundary;
    // 경계 폴리곤 표시
    L.geoJSON(fc, {
      style: { color: COLORS[region], weight: 2.5, fill: true, fillColor: COLORS[region], fillOpacity: 0.06, dashArray: "6 4" }
    }).addTo(map);

    const coords = fc.features.flatMap(f => {
      const flat = [];
      const scan = c => Array.isArray(c[0]) ? c.forEach(scan) : flat.push(L.latLng(c[1], c[0]));
      scan(f.geometry.coordinates);
      return flat;
    });
    map.fitBounds(L.latLngBounds(coords), { padding: [30, 30] });
  }

  updateAccess(30);
  document.querySelector("#time-slider").addEventListener("input", e => updateAccess(Number(e.target.value)));
  const busToggle = document.querySelector("#bus-toggle");
  if (busToggle) {
    busToggle.addEventListener("change", () => updateAccess(Number(document.querySelector("#time-slider").value)));
  }
  const accessMetrics = document.querySelector(".access-metrics");
  if (accessMetrics && !document.querySelector("#access-score-row")) {
    accessMetrics.insertAdjacentHTML("beforeend", `
      <div class="access-row" id="access-score-row">
        <span>접근성 보조지수<small>도달역·노선·버스정류장 반영</small></span>
        <div class="bar-pair">
          <div class="bar-line"><strong class="pangyo-text" id="access-score-p">--</strong><i id="access-score-p-bar" class="p-bar"></i></div>
          <div class="bar-line"><strong class="cheongna-text" id="access-score-c">--</strong><i id="access-score-c-bar" class="c-bar"></i></div>
        </div>
      </div>
    `);
  }
}

function updateAccess(minutes) {
  document.querySelector("#time-value").textContent = minutes;
  const values = {};

  for (const region of ["pangyo", "cheongna"]) {
    const map = state.maps[`access-${region}`];
    const center = state.center[region];
    const walk = ACCESS_WALK[region];
    // 도보 구간은 5km/h로 비례 성장, 역 도착 후부터 지하철 40km/h 추가
    const radiusKm = minutes <= walk.mins
      ? minutes * (5 / 60)
      : walk.km + (minutes - walk.mins) * (40 / 60);
    const circle = turf.circle([center.lng, center.lat], radiusKm, { units: "kilometers", steps: 72 });

    if (state.layers[`iso-${region}`]) map.removeLayer(state.layers[`iso-${region}`]);
    const isoLayer = L.geoJSON(circle, {
      style: { color: COLORS[region], weight: 2.5, fillColor: COLORS[region], fillOpacity: 0.15 }
    }).addTo(map);
    state.layers[`iso-${region}`] = isoLayer;
    map.fitBounds(isoLayer.getBounds(), { padding: [24, 24], maxZoom: 13, minZoom: 7 });

    const transitMins = Math.max(0, minutes - walk.mins);
    // 통계는 핵심역 출발 기준 노동시장 잠재력 — 슬라이더 값을 역 출발 시간으로 직접 사용
    const isoStats = interpolateIso(region, Math.max(5, Math.min(60, minutes)));
    const stationList = reachableStations(region, transitMins);
    const lineCount = new Set(stationList.flatMap(s => s.lines || [])).size;
    const busStops = countBusInAccessCircle(region, circle);
    const score = accessibilityIndex(isoStats, stationList.length, busStops.length, lineCount);
    values[region] = { ...isoStats, stationCount: stationList.length, lineCount, busCount: busStops.length, score };

    if (state.layers[`dots-${region}`]) state.layers[`dots-${region}`].forEach(layer => map.removeLayer(layer));
    state.layers[`dots-${region}`] = stationList.map(s =>
      L.circleMarker([s.lat, s.lng], {
        radius: 4.8, color: "#fff", weight: 1.2,
        fillColor: COLORS[region], fillOpacity: 0.88,
        pane: "stationPane"
      }).bindTooltip(`${s.name}<br>${(s.lines || []).join(" · ")}<br>도달 ${s.minutes + walk.mins}분`, { direction: "top", offset: [0, -8] }).addTo(map)
    );

    // 도달 가능 역 볼록 껍질(Convex Hull) — 철도망 방향성을 직관적으로 표현
    if (state.layers[`hull-${region}`]) map.removeLayer(state.layers[`hull-${region}`]);
    state.layers[`hull-${region}`] = null;
    if (stationList.length >= 3) {
      const pts = turf.featureCollection(stationList.map(s => turf.point([s.lng, s.lat])));
      try {
        const hull = turf.convex(pts);
        if (hull && hull.geometry.type === 'Polygon') {
          state.layers[`hull-${region}`] = L.geoJSON(hull, {
            style: { color: COLORS[region], weight: 1.5, dashArray: "4 3", fill: true, fillColor: COLORS[region], fillOpacity: 0.07 }
          }).addTo(map);
        }
      } catch {}
    }

    if (state.layers[`bus-${region}`]) state.layers[`bus-${region}`].forEach(layer => map.removeLayer(layer));
    const showBus = document.querySelector("#bus-toggle")?.checked !== false;
    state.layers[`bus-${region}`] = showBus ? busStops.map(s =>
      L.circleMarker([s.lat, s.lng], {
        radius: 2.6, color: "#fff", weight: 0.8,
        fillColor: "#111827", fillOpacity: 0.55,
        pane: "busPane"
      }).addTo(map)
    ) : [];

    const stationEl = document.querySelector(`#${region}-stations`);
    stationEl.innerHTML = `도달역 ${stationList.length}개 · 노선 ${lineCount}개<small style="opacity:.6">(버스정류장 ${busStops.length}개 포함)</small>`;
  }

  const maxPop = Math.max(values.pangyo.pop, values.cheongna.pop, 1);
  const maxWorkers = Math.max(values.pangyo.workers, values.cheongna.workers, 1);
  const maxScore = Math.max(values.pangyo.score, values.cheongna.score, 1);
  document.querySelector("#access-pop-p").textContent = compact.format(values.pangyo.pop);
  document.querySelector("#access-pop-c").textContent = compact.format(values.cheongna.pop);
  document.querySelector("#access-worker-p").textContent = compact.format(values.pangyo.workers);
  document.querySelector("#access-worker-c").textContent = compact.format(values.cheongna.workers);
  document.querySelector("#access-pop-p-bar").style.width = `${values.pangyo.pop / maxPop * 100}%`;
  document.querySelector("#access-pop-c-bar").style.width = `${values.cheongna.pop / maxPop * 100}%`;
  document.querySelector("#access-worker-p-bar").style.width = `${values.pangyo.workers / maxWorkers * 100}%`;
  document.querySelector("#access-worker-c-bar").style.width = `${values.cheongna.workers / maxWorkers * 100}%`;
  const scoreP = document.querySelector("#access-score-p");
  const scoreC = document.querySelector("#access-score-c");
  const scorePBar = document.querySelector("#access-score-p-bar");
  const scoreCBar = document.querySelector("#access-score-c-bar");
  if (scoreP && scoreC && scorePBar && scoreCBar) {
    scoreP.textContent = values.pangyo.score;
    scoreC.textContent = values.cheongna.score;
    scorePBar.style.width = `${values.pangyo.score / maxScore * 100}%`;
    scoreCBar.style.width = `${values.cheongna.score / maxScore * 100}%`;
  }

  const accessScoreP = document.querySelector("#access-score-p");
  const accessScoreC = document.querySelector("#access-score-c");
  if (accessScoreP && accessScoreC) {
    accessScoreP.textContent = values.pangyo.score;
    accessScoreC.textContent = values.cheongna.score;
  }
}

function computeStationDist() {
  const stationCoords = {
    pangyo: [127.111157, 37.394569],
    cheongna: [126.624645, 37.556485]
  };
  const result = {};
  for (const region of ["pangyo", "cheongna"]) {
    try {
      const features = state.data[region].boundary.features.filter(
        f => f.geometry && (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon")
      );
      if (!features.length) { result[region] = null; continue; }
      let merged = features[0];
      for (let i = 1; i < features.length; i++) {
        try { merged = turf.union(merged, features[i]); } catch {}
      }
      const centroid = turf.centroid(merged);
      const station = turf.point(stationCoords[region]);
      const km = turf.distance(centroid, station, { units: "kilometers" });
      result[region] = Math.round(km * 10) / 10;
    } catch {
      result[region] = null;
    }
  }
  return result;
}

function countBusInBoundary(region) {
  const stops = state.data.bus?.[region] || [];
  const features = state.data[region].boundary.features.filter(f => f.geometry);
  if (!features.length) return stops.length;
  let merged = features[0];
  for (let i = 1; i < features.length; i++) {
    try { merged = turf.union(merged, features[i]); } catch {}
  }
  return stops.filter(s => {
    try { return turf.booleanPointInPolygon(turf.point([s.lng, s.lat]), merged); } catch { return false; }
  }).length;
}

// LUM: n은 두 지역 통합 최대 카테고리 수(5)로 고정 → 지역 간 비교 가능
const LUM_N_CATEGORIES = 5;
function computeLUM(usePct) {
  const values = Object.values(usePct).filter(v => Number(v) > 0);
  if (values.length <= 1) return "0.00";
  const total = values.reduce((sum, v) => sum + v, 0);
  const entropy = values.reduce((sum, v) => {
    const p = v / total;
    return sum - p * Math.log(p);
  }, 0);
  return (entropy / Math.log(LUM_N_CATEGORIES)).toFixed(2);
}

function renderSidebar() {
  const p = state.data.summary.pangyo;
  const c = state.data.summary.cheongna;
  const dist = computeStationDist();
  const pHH = Math.round(p.socio.residents / 2.4);
  const cHH = Math.round(c.socio.residents / 2.4);
  const pLUM = computeLUM(p.building.use_pct);
  const cLUM = computeLUM(c.building.use_pct);
  const pBus = countBusInBoundary("pangyo");
  const cBus = countBusInBoundary("cheongna");
  const priceK = v => v ? `${(v / 10000).toFixed(0)}만원/㎡` : "—";
  const pJH = p.socio.job_housing_ratio ? `${p.socio.job_housing_ratio.toFixed(1)}` : "—";
  const cJH = c.socio.job_housing_ratio ? `${c.socio.job_housing_ratio.toFixed(2)}` : "—";
  const metrics = [
    ["면적", `${p.meta.area_ha}ha`, `${c.meta.area_ha}ha`],
    ["주민 수", `${number.format(p.socio.residents)}명`, `${number.format(c.socio.residents)}명`],
    ["추정 가구수", `약 ${number.format(pHH)}가구`, `약 ${number.format(cHH)}가구`],
    ["건축물 수", `${p.building.total_count}동`, `${c.building.total_count}동`],
    ["평균 용적률", `${p.building.avg_far}%`, `${c.building.avg_far}%`],
    ["평균 건폐율", `${p.building.avg_bcr}%`, `${c.building.avg_bcr}%`],
    ["토지이용혼합도(LUM)", pLUM, cLUM],
    ["버스정류장(경계 내)", `${pBus}개`, `${cBus}개`],
    ["종사자 밀도", `${number.format(p.socio.workers_per_ha)}명/ha`, `${number.format(c.socio.workers_per_ha)}명/ha`],
    ["사업체 밀도", `${number.format(p.socio.businesses_per_ha)}개/ha`, `${number.format(c.socio.businesses_per_ha)}개/ha`],
    ["직주비", `${pJH} : 1`, `${cJH} : 1`],
    ["정보통신 비중", `${p.socio.industry["정보통신"]}%`, `${c.socio.industry["정보통신"]}%`],
    ["평균 공시지가", priceK(p.land.avg_land_price), priceK(c.land.avg_land_price)],
    ["역중심 거리", dist.pangyo ? `${dist.pangyo}km` : "—", dist.cheongna ? `${dist.cheongna}km` : "—"]
  ];

  document.querySelector("#metric-table").innerHTML = metrics.map(row =>
    `<div class="metric-row"><span>${row[0]}</span><strong>${row[1]}</strong><strong>${row[2]}</strong></div>`
  ).join("");

  const densityRatio = perHa(p.socio.workers, p.meta.area_ha) / Math.max(perHa(c.socio.workers, c.meta.area_ha), 1);
  document.querySelector("#finding-employment").textContent = `판교 종사자 밀도는 ${number.format(p.socio.workers_per_ha)}명/ha, 청라는 ${number.format(c.socio.workers_per_ha)}명/ha로 ${densityRatio.toFixed(1)}배 차이입니다.`;
  document.querySelector("#finding-industry").textContent = `판교는 정보통신 ${p.socio.industry["정보통신"]}%, 청라는 정보통신 ${c.socio.industry["정보통신"]}%로 업종 구조가 뚜렷하게 다릅니다.`;
}

function chartDefaults() {
  Chart.defaults.font.family = "'IBM Plex Sans KR', sans-serif";
  Chart.defaults.color = "#6b7789";
  Chart.defaults.plugins.legend.labels.usePointStyle = true;
  Chart.defaults.plugins.legend.labels.boxWidth = 8;
}

function doughnut(id, stats) {
  const labels = Object.keys(stats.building.use_pct);
  return new Chart(document.querySelector(id), {
    type: "doughnut",
    data: {
      labels,
      datasets: [{
        data: labels.map(k => stats.building.use_pct[k]),
        backgroundColor: labels.map(k => COLORS[k] || COLORS.기타),
        borderWidth: 2,
        borderColor: "#fff"
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "64%",
      plugins: {
        legend: { position: "bottom" },
        tooltip: { callbacks: { label: c => `${c.label}: ${c.raw}%` } }
      }
    }
  });
}

function landuseChart(id, stats) {
  const raw = stats.land.landuse_pct;
  const entries = Object.entries(raw)
    .filter(([, v]) => Number(v) > 0)
    .map(([k, v]) => [(!k || k === "미분류") ? "국ㆍ공유지(도로·공원 등)" : k, v]);
  return new Chart(document.querySelector(id), {
    type: "doughnut",
    data: {
      labels: entries.map(([k]) => k),
      datasets: [{
        data: entries.map(([, v]) => v),
        backgroundColor: entries.map(([k]) => LANDUSE_COLORS[k] || LANDUSE_COLORS.미분류),
        borderWidth: 2,
        borderColor: "#fff"
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "66%",
      plugins: {
        legend: { position: "bottom" },
        tooltip: { callbacks: { label: c => `${c.label}: ${c.raw}%` } }
      }
    }
  });
}

function initCharts() {
  chartDefaults();
  const p = state.data.summary.pangyo;
  const c = state.data.summary.cheongna;

  state.charts.push(new Chart(document.querySelector("#density-chart"), {
    type: "bar",
    data: {
      labels: ["인구밀도", "종사자밀도", "사업체밀도"],
      datasets: [
        { label: "판교", data: [perHa(p.socio.residents, p.meta.area_ha), p.socio.workers_per_ha, p.socio.businesses_per_ha], backgroundColor: COLORS.pangyo, borderRadius: 3 },
        { label: "청라", data: [perHa(c.socio.residents, c.meta.area_ha), c.socio.workers_per_ha, c.socio.businesses_per_ha], backgroundColor: COLORS.cheongna, borderRadius: 3 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: "y",
      scales: {
        x: { beginAtZero: true, grid: { color: "#edf0f3" } },
        y: { grid: { display: false } }
      }
    }
  }));

  state.charts.push(doughnut("#pangyo-use-chart", p));
  state.charts.push(doughnut("#cheongna-use-chart", c));
  state.charts.push(landuseChart("#pangyo-landuse-chart", p));
  state.charts.push(landuseChart("#cheongna-landuse-chart", c));

  state.charts.push(new Chart(document.querySelector("#access-chart"), {
    type: "line",
    data: {
      labels: p.transport.isochrone.map(d => d.minutes),
      datasets: [
        { label: "판교", data: p.transport.isochrone.map(d => d.workers), borderColor: COLORS.pangyo, backgroundColor: "rgba(37,99,235,.08)", fill: true, tension: 0.3, pointRadius: 2 },
        { label: "청라", data: c.transport.isochrone.map(d => d.workers), borderColor: COLORS.cheongna, backgroundColor: "rgba(220,63,55,.06)", fill: true, tension: 0.3, pointRadius: 2 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { title: { display: true, text: "소요시간(분)" }, grid: { display: false } },
        y: { ticks: { callback: v => compact.format(v) }, grid: { color: "#edf0f3" } }
      }
    }
  }));

  // "기타" 제외 — 90%짜리 catch-all이 다른 업종을 시각적으로 묻어버림
  const industryLabels = ["정보통신", "전문과학기술", "금융보험", "제조"];
  state.charts.push(new Chart(document.querySelector("#industry-chart"), {
    type: "bar",
    data: {
      labels: industryLabels,
      datasets: [
        { label: "판교", data: industryLabels.map(k => p.socio.industry[k]), backgroundColor: COLORS.pangyo, borderRadius: 3 },
        { label: "청라", data: industryLabels.map(k => c.socio.industry[k]), backgroundColor: COLORS.cheongna, borderRadius: 3 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "top" },
        subtitle: { display: true, text: "※ 기타 업종 제외 (판교 28.6%, 청라 90.2%)", color: "#9fabb9", font: { size: 10 }, padding: { bottom: 8 } }
      },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true, max: 50, ticks: { callback: v => `${v}%` }, grid: { color: "#edf0f3" } }
      }
    }
  }));

  // 08 직주비 비교 — 100배 차이라 로그 스케일 사용
  state.charts.push(new Chart(document.querySelector("#ratio-chart"), {
    type: "bar",
    data: {
      labels: ["판교테크노밸리", "청라국제업무지구"],
      datasets: [{
        label: "직주비 (종사자÷상주인구)",
        data: [p.socio.job_housing_ratio, c.socio.job_housing_ratio],
        backgroundColor: [COLORS.pangyo, COLORS.cheongna],
        borderRadius: 4
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => `직주비 ${Number(ctx.raw).toFixed(2)} : 1` } },
        subtitle: { display: true, text: "※ 로그 스케일 — 1.0 기준선: 종사자=상주인구", color: "#9fabb9", font: { size: 10 }, padding: { bottom: 8 } }
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          type: "logarithmic",
          min: 0.1,
          grid: { color: "#edf0f3" },
          ticks: {
            callback: v => [0.1, 0.5, 1, 5, 10, 50, 100].includes(v) ? `${v} : 1` : ""
          }
        }
      }
    }
  }));

  // 09 버스정류소 밀도
  const pBusN = countBusInBoundary("pangyo");
  const cBusN = countBusInBoundary("cheongna");

  const pBusDens = Math.round(pBusN / p.meta.area_ha * 100);
  const cBusDens = Math.round(cBusN / c.meta.area_ha * 100);
  state.charts.push(new Chart(document.querySelector("#bus-chart"), {
    type: "bar",
    data: {
      labels: ["판교테크노밸리", "청라국제업무지구"],
      datasets: [
        { label: "정류소 수(개)", data: [pBusN, cBusN], backgroundColor: [COLORS.pangyo, COLORS.cheongna], borderRadius: 4, yAxisID: "y" },
        { label: "밀도(개/km²)", data: [pBusDens, cBusDens], backgroundColor: ["rgba(37,99,235,.3)", "rgba(220,63,55,.3)"], borderRadius: 4, yAxisID: "y2" }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false } },
        y:  { beginAtZero: true, position: "left",  title: { display: true, text: "정류소 수(개)" }, grid: { color: "#edf0f3" } },
        y2: { beginAtZero: true, position: "right", title: { display: true, text: "밀도(개/km²)" }, grid: { display: false } }
      }
    }
  }));

  // 10 OSM 도로망 밀도 (지정 데이터 §3-0)
  const pRoadDens = p.transport?.road_density_km_per_ha ?? 0;
  const cRoadDens = c.transport?.road_density_km_per_ha ?? 0;
  const pRoadKm   = p.transport?.road_total_km ?? 0;
  const cRoadKm   = c.transport?.road_total_km ?? 0;
  const roadCanvas = document.querySelector("#road-chart");
  if (roadCanvas) {
    state.charts.push(new Chart(roadCanvas, {
      type: "bar",
      data: {
        labels: ["판교테크노밸리", "청라국제업무지구"],
        datasets: [
          { label: "도로연장 밀도(km/ha)", data: [pRoadDens, cRoadDens], backgroundColor: [COLORS.pangyo, COLORS.cheongna], borderRadius: 4, yAxisID: "y" },
          { label: "총 도로연장(km)", data: [pRoadKm, cRoadKm], backgroundColor: ["rgba(37,99,235,.3)", "rgba(220,63,55,.3)"], borderRadius: 4, yAxisID: "y2" }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          subtitle: { display: true, text: "출처: OpenStreetMap (OSM) — 구역 경계 내 클리핑", color: "#9fabb9", font: { size: 10 }, padding: { bottom: 8 } }
        },
        scales: {
          x: { grid: { display: false } },
          y:  { beginAtZero: true, position: "left",  title: { display: true, text: "밀도(km/ha)" }, grid: { color: "#edf0f3" } },
          y2: { beginAtZero: true, position: "right", title: { display: true, text: "총 도로연장(km)" }, grid: { display: false } }
        }
      }
    }));
  }
}

function initTabs() {
  document.querySelectorAll(".tab").forEach(button => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b === button));
      document.querySelectorAll(".tab-panel").forEach(panel => panel.classList.toggle("active", panel.id === `tab-${button.dataset.tab}`));
      requestAnimationFrame(() => {
        Object.values(state.maps).forEach(map => map.invalidateSize());
        state.charts.forEach(chart => chart.resize());
      });
    });
  });
}

async function init() {
  try {
    await loadData();
    renderSidebar();
    initComparisonMaps();
    initAccessMaps();
    initCharts();
    initTabs();
  } catch (error) {
    console.error(error);
    document.querySelector("#loading p").textContent = "데이터 로딩에 실패했습니다. 로컬 서버로 실행 중인지 확인하세요.";
    return;
  }
  setTimeout(() => document.querySelector("#loading").classList.add("hidden"), 300);
}

init();
