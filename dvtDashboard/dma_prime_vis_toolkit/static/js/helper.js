export function toIdFriendly(str) {
  return str.replace(/\s+/g, "-");
}

export function getDateWithOffset(date, offset) {
  return dayjs(date).add(offset, "week").format("YYYY-MM-DD");
}

const GEOJSON_ENDPOINTS = {
  zcta: "/data/map/zcta",
  county: "/data/map/county",
};

const COUNTY_TO_REGION_URL = "/static/assets/GeoJSON/SC_county_to_region.json";
const geoFeatureCache = new Map();
let countyToRegionPromise = null;

async function fetchJson(url) {
  const response = await fetch(url, { credentials: "same-origin" });

  if (!response.ok) {
    throw new Error(`Failed to load ${url}: ${response.status}`);
  }

  return response.json();
}

async function loadGeoFeatures(geographicUnit) {
  if (!geoFeatureCache.has(geographicUnit)) {
    const endpoint = GEOJSON_ENDPOINTS[geographicUnit];

    if (!endpoint) {
      throw new Error(`Unsupported geographic unit: ${geographicUnit}`);
    }

    geoFeatureCache.set(
      geographicUnit,
      fetchJson(endpoint).then((geojson) =>
        (geojson.features || []).map((feature) => ({
          feature,
          bbox: getGeometryBbox(feature.geometry),
        })),
      ),
    );
  }

  return geoFeatureCache.get(geographicUnit);
}

async function loadCountyToRegion() {
  if (!countyToRegionPromise) {
    countyToRegionPromise = fetchJson(COUNTY_TO_REGION_URL);
  }

  return countyToRegionPromise;
}

function normalizeLatLon(lat, lon) {
  let latitude = lat;
  let longitude = lon;

  if (lon === undefined && lat && typeof lat === "object") {
    if (Array.isArray(lat)) {
      const first = Number(lat[0]);
      const second = Number(lat[1]);
      const looksLikeLngLat = first < 0 && second > 0;

      latitude = looksLikeLngLat ? second : first;
      longitude = looksLikeLngLat ? first : second;
    } else {
      latitude = lat.lat ?? lat.latitude;
      longitude = lat.lon ?? lat.lng ?? lat.longitude;
    }
  }

  latitude = Number(latitude);
  longitude = Number(longitude);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    throw new TypeError("Expected a valid latitude and longitude.");
  }

  return { lat: latitude, lon: longitude };
}

function getGeometryBbox(geometry) {
  const bbox = {
    minLon: Infinity,
    minLat: Infinity,
    maxLon: -Infinity,
    maxLat: -Infinity,
  };

  visitCoordinates(geometry?.coordinates, ([lon, lat]) => {
    bbox.minLon = Math.min(bbox.minLon, lon);
    bbox.minLat = Math.min(bbox.minLat, lat);
    bbox.maxLon = Math.max(bbox.maxLon, lon);
    bbox.maxLat = Math.max(bbox.maxLat, lat);
  });

  return bbox;
}

function visitCoordinates(coordinates, callback) {
  if (!Array.isArray(coordinates)) return;

  if (
    coordinates.length >= 2 &&
    typeof coordinates[0] === "number" &&
    typeof coordinates[1] === "number"
  ) {
    callback(coordinates);
    return;
  }

  coordinates.forEach((child) => visitCoordinates(child, callback));
}

function bboxContainsPoint(bbox, lon, lat) {
  return (
    lon >= bbox.minLon &&
    lon <= bbox.maxLon &&
    lat >= bbox.minLat &&
    lat <= bbox.maxLat
  );
}

function geometryContainsPoint(geometry, lon, lat) {
  if (geometry?.type === "Polygon") {
    return polygonContainsPoint(geometry.coordinates, lon, lat);
  }

  if (geometry?.type === "MultiPolygon") {
    return geometry.coordinates.some((polygon) =>
      polygonContainsPoint(polygon, lon, lat),
    );
  }

  return false;
}

function polygonContainsPoint(rings, lon, lat) {
  if (!Array.isArray(rings) || !rings.length) return false;
  if (!ringContainsPoint(rings[0], lon, lat)) return false;

  return !rings
    .slice(1)
    .some((hole) => ringContainsPoint(hole, lon, lat));
}

function ringContainsPoint(ring, lon, lat) {
  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];

    if (pointIsOnSegment(lon, lat, xi, yi, xj, yj)) {
      return true;
    }

    const intersects =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;

    if (intersects) inside = !inside;
  }

  return inside;
}

function pointIsOnSegment(px, py, x1, y1, x2, y2) {
  const epsilon = 1e-10;
  const cross = (py - y1) * (x2 - x1) - (px - x1) * (y2 - y1);

  if (Math.abs(cross) > epsilon) return false;

  return (
    px >= Math.min(x1, x2) - epsilon &&
    px <= Math.max(x1, x2) + epsilon &&
    py >= Math.min(y1, y2) - epsilon &&
    py <= Math.max(y1, y2) + epsilon
  );
}

async function findFeatureByLatLon(geographicUnit, lat, lon) {
  const point = normalizeLatLon(lat, lon);
  const features = await loadGeoFeatures(geographicUnit);

  return (
    features.find(({ feature, bbox }) => {
      if (!bboxContainsPoint(bbox, point.lon, point.lat)) return false;
      return geometryContainsPoint(feature.geometry, point.lon, point.lat);
    })?.feature || null
  );
}

export async function findZctaByLatLon(lat, lon) {
  const feature = await findFeatureByLatLon("zcta", lat, lon);

  return feature?.properties?.ZCTA || null;
}

export async function findCountyByLatLon(lat, lon) {
  const feature = await findFeatureByLatLon("county", lat, lon);

  return feature?.properties?.NAME || null;
}

export async function findRegionByLatLon(lat, lon) {
  const county = await findCountyByLatLon(lat, lon);

  if (!county) return null;

  const countyToRegion = await loadCountyToRegion();

  return countyToRegion[county.toLowerCase()] || null;
}
