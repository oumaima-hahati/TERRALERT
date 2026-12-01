#!/usr/bin/env python3
"""Build Leaflet overlays from inspected TERRALERT Drive products (GDAL + NumPy)."""
import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from osgeo import gdal, ogr, osr

# Display breaks, independent of any scientific hazard thresholds.
RASTERS = {
    "elevation": ([0, 50, 100, 200, 400], "m", ["#ebf4d2", "#bacf88", "#85aa70", "#517759", "#694e45"]),
    "slope": ([0, 5, 15, 30, 45], "°", ["#fff4c8", "#f9d88d", "#ed9a5b", "#cd5c49", "#8d3b49"]),
    "river-distance": ([0, 250, 500, 1000, 2000], "m", ["#194e82", "#397cb4", "#6ba9cb", "#a9cddc", "#e1edf0"]),
    "mfd": ([0, .01, .1, 1, 10, 100], "km²", ["#e9f5ed", "#bcded3", "#87c4b4", "#4a9e9c", "#347b8e", "#1c535b"]),
}
VECTOR_FIELDS = {
    "watersheds": {"HYBAS_ID": "basin_id"},
    "facilities": {"name": "name", "amenity": "kind"},
    "fire-archive": {"CONFIDENCE": "confidence_pct", "FRP": "frp_mw", "SATELLITE": "satellite"},
}


def raster(path, target, breaks, unit, colors):
    source = gdal.Open(str(path))
    band = source.GetRasterBand(1)
    if source.GetSpatialRef().GetAuthorityCode(None) != "26191" or band.GetNoDataValue() != -9999:
        raise ValueError(f"Unexpected CRS or NoData: {path.name}")
    web = gdal.Warp("", source, format="MEM", dstSRS="EPSG:3857", resampleAlg="near")
    values = web.GetRasterBand(1).ReadAsArray()
    valid = np.isfinite(values) & (values != -9999)
    if not np.any(valid) or np.any(values[valid] < 0):
        raise ValueError(f"Unexpected values: {path.name}")
    pixels = np.digitize(values, breaks[1:])
    image = gdal.GetDriverByName("MEM").Create("", web.RasterXSize, web.RasterYSize, 4, gdal.GDT_Byte)
    for i, role in enumerate((gdal.GCI_RedBand, gdal.GCI_GreenBand, gdal.GCI_BlueBand, gdal.GCI_AlphaBand)):
        out = image.GetRasterBand(i + 1)
        out.SetColorInterpretation(role)
        if i == 3:
            visible = valid & (pixels != 0) if target.stem == "mfd" else valid
            out.WriteArray(np.where(visible, 255, 0).astype(np.uint8))
        else:
            palette = np.array([int(color[1 + i * 2:3 + i * 2], 16) for color in colors], dtype=np.uint8)
            out.WriteArray(np.where(valid, palette[pixels], 0))
    gdal.GetDriverByName("PNG").CreateCopy(str(target), image)
    x, dx, _, y, _, dy = web.GetGeoTransform()
    mercator, wgs84 = osr.SpatialReference(), osr.SpatialReference()
    mercator.ImportFromEPSG(3857)
    wgs84.ImportFromEPSG(4326)
    wgs84.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    transform = osr.CoordinateTransformation(mercator, wgs84)
    west, north, _ = transform.TransformPoint(x, y)
    east, south, _ = transform.TransformPoint(x + dx * web.RasterXSize, y + dy * web.RasterYSize)
    return {"bounds": [[south, west], [north, east]], "breaks": breaks, "unit": unit, "colors": (["transparent", *colors[1:]] if target.stem == "mfd" else colors)}


def vector(path, target, kind):
    source = ogr.Open(str(path))
    layer = source.GetLayer()
    if layer.GetSpatialRef().GetAuthorityCode(None) != "4326":
        raise ValueError(f"Expected WGS84: {path.name}")
    features = []
    for row in layer:
        geom = row.GetGeometryRef()
        if geom is None or geom.IsEmpty() or not geom.IsValid():
            raise ValueError(f"Invalid geometry: {path.name} / {row.GetFID()}")
        if kind == "facilities" and row["amenity"] not in {"school", "hospital", "clinic", "fire_station"}:
            continue
        fields = {label: row[key] for key, label in VECTOR_FIELDS[kind].items()}
        if kind == "fire-archive":
            detected = datetime.strptime(f'{row["ACQ_DATE"]} {str(row["ACQ_TIME"]).zfill(4)}', "%Y/%m/%d %H%M")
            fields["detected_at"] = detected.replace(tzinfo=timezone.utc).isoformat()
            fields["commune_code"] = row["ISO"]
            fields["detection_type"] = row["TYPE"]
        geometry = json.loads(geom.ExportToJson())
        features.append({"type": "Feature", "geometry": geometry, "properties": fields})
    target.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")) + "\n")
    return {"count": len(features)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in (*RASTERS, *VECTOR_FIELDS):
        parser.add_argument(f"--{key}", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for key, style in RASTERS.items():
        src = getattr(args, key.replace("-", "_"))
        manifest[key] = raster(src, args.output / f"{key}.png", *style)
    for key in VECTOR_FIELDS:
        src = getattr(args, key.replace("-", "_"))
        manifest[key] = vector(src, args.output / f"{key}.geojson", key)
    for key, item in manifest.items():
        src = getattr(args, key.replace("-", "_"))
        item["source_file"] = src.name
        item["sha256"] = hashlib.sha256(src.read_bytes()).hexdigest()
    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    gdal.UseExceptions()
    ogr.UseExceptions()
    main()
