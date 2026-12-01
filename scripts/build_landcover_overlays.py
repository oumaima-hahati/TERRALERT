#!/usr/bin/env python3

import json
import hashlib
from pathlib import Path

import numpy as np
from osgeo import gdal, ogr, osr

gdal.UseExceptions()
ogr.UseExceptions()

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend/src/assets/gis"
BOUNDARY = ROOT / "database/postgis/data/communes_26191.gpkg"

SOURCE = next(
    Path.home().joinpath("Downloads").rglob(
        "occupation_sol_TERRALERT_26191_FIXED.tif"
    )
)

CLASSES = {
    10: ("Tree cover", "#006400"),
    20: ("Shrubland", "#ffbb22"),
    30: ("Grassland", "#ffff4c"),
    40: ("Cropland", "#f096ff"),
    50: ("Built-up areas", "#fa0000"),
    60: ("Bare or sparse vegetation", "#b4b4b4"),
    80: ("Water bodies", "#0064c8"),
    90: ("Herbaceous wetland", "#0096a0"),
}

print("Source:", SOURCE)
print("Boundary:", BOUNDARY)

source = gdal.Open(str(SOURCE))

assert source.GetSpatialRef().GetAuthorityCode(None) == "26191"
assert source.GetRasterBand(1).GetNoDataValue() == -9999

boundary = ogr.Open(str(BOUNDARY))
assert boundary.GetLayer().GetFeatureCount() == 11

web = gdal.Warp(
    "",
    source,
    format="MEM",
    dstSRS="EPSG:3857",
    cutlineDSName=str(BOUNDARY),
    cutlineLayer="communes_26191",
    cropToCutline=True,
    resampleAlg="near",
    srcNodata=-9999,
    dstNodata=-9999,
)

values = web.GetRasterBand(1).ReadAsArray()

unknown = set(np.unique(values)) - set(CLASSES) - {0, -9999}

if unknown:
    raise ValueError(f"Unknown classes: {unknown}")

x, dx, _, y, _, dy = web.GetGeoTransform()

mercator = osr.SpatialReference()
mercator.ImportFromEPSG(3857)

wgs84 = osr.SpatialReference()
wgs84.ImportFromEPSG(4326)
wgs84.SetAxisMappingStrategy(
    osr.OAMS_TRADITIONAL_GIS_ORDER
)

transform = osr.CoordinateTransformation(
    mercator, wgs84
)

west, north, _ = transform.TransformPoint(x, y)
east, south, _ = transform.TransformPoint(
    x + dx * web.RasterXSize,
    y + dy * web.RasterYSize
)

bounds = [[south, west], [north, east]]

manifest_path = OUT / "manifest.json"
manifest = json.loads(manifest_path.read_text())

checksum = hashlib.sha256(
    SOURCE.read_bytes()
).hexdigest()


def generate(name, categories):
    rgba = np.zeros(
        (4, web.RasterYSize, web.RasterXSize),
        dtype=np.uint8
    )

    legend = []

    for codes, label, color in categories:
        mask = np.isin(values, codes)

        rgb = [
            int(color[i:i+2], 16)
            for i in (1, 3, 5)
        ]

        for i, channel in enumerate(rgb):
            rgba[i][mask] = channel

        rgba[3][mask] = 255

        legend.append({
            "label": label,
            "color": color,
            "codes": codes,
        })

    assert np.any(rgba[3] > 0), name

    image = gdal.GetDriverByName("MEM").Create(
        "",
        web.RasterXSize,
        web.RasterYSize,
        4,
        gdal.GDT_Byte
    )

    roles = [
        gdal.GCI_RedBand,
        gdal.GCI_GreenBand,
        gdal.GCI_BlueBand,
        gdal.GCI_AlphaBand,
    ]

    for i, role in enumerate(roles):
        band = image.GetRasterBand(i + 1)
        band.SetColorInterpretation(role)
        band.WriteArray(rgba[i])

    target = OUT / f"{name}.png"

    result = gdal.GetDriverByName("PNG").CreateCopy(
        str(target), image
    )
    result = None

    manifest[name] = {
        "bounds": bounds,
        "categories": legend,
        "unit": "",
        "source_file": SOURCE.name,
        "sha256": checksum,
        "projection": "EPSG:3857",
        "source_resolution_m": 10,
        "classification_status": "Provisional",
        "classification_note":
            "WorldCover-compatible codes; "
            "original product version unconfirmed.",
    }

    print(
        name,
        "| visible pixels:",
        np.count_nonzero(rgba[3]),
        "| size:",
        round(target.stat().st_size / 1024),
        "KB"
    )


generate(
    "landcover",
    [
        ([code], label, color)
        for code, (label, color) in CLASSES.items()
    ]
)

generate(
    "urban-landcover",
    [([50], "Built-up areas", "#fa0000")]
)

generate(
    "tree-cover",
    [([10], "Tree cover", "#006400")]
)

generate(
    "vegetation-cover",
    [
        ([10], "Tree cover", "#006400"),
        ([20], "Shrubland", "#ffbb22"),
        ([30], "Grassland", "#a6d854"),
        ([40], "Cropland", "#e0b84c"),
    ]
)

manifest_path.write_text(
    json.dumps(manifest, indent=2) + "\n"
)

print("\nSUCCESS: Four land-cover overlays generated.")
print("Bounds:", bounds)
