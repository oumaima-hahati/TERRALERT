"""Experimental flood visualization using IDW."""

import numpy as np
import geopandas as gpd

from scipy.spatial import cKDTree
from rasterio.features import geometry_mask
from rasterio.transform import from_origin


def interpolate_idw(
    grid,
    boundaries,
    field,
    resolution=250,
    power=2,
    neighbours=6,
):

    # Metric projection for distance calculations.
    grid = grid.to_crs(32629)
    boundaries = boundaries.to_crs(32629)

    territory = boundaries.geometry.union_all()

    grid = grid.copy()
    grid.geometry = grid.geometry.intersection(
        territory
    )

    grid = grid[
        ~grid.geometry.is_empty
    ].copy()

    valid = grid[
        np.isfinite(grid[field])
    ].copy()

    if len(valid) < 3:
        raise ValueError(
            "Insufficient valid prediction cells"
        )

    points = valid.geometry.representative_point()

    coordinates = np.column_stack([
        points.x,
        points.y
    ])

    values = valid[field].to_numpy(float)

    west, south, east, north = boundaries.total_bounds

    width = int(np.ceil(
        (east - west) / resolution
    ))

    height = int(np.ceil(
        (north - south) / resolution
    ))

    transform = from_origin(
        west, north, resolution, resolution
    )

    x = west + (
        np.arange(width) + 0.5
    ) * resolution

    y = north - (
        np.arange(height) + 0.5
    ) * resolution

    xx, yy = np.meshgrid(x, y)

    targets = np.column_stack([
        xx.ravel(),
        yy.ravel()
    ])

    tree = cKDTree(coordinates)

    distances, indices = tree.query(
        targets,
        k=min(neighbours, len(valid))
    )

    weights = 1 / np.maximum(
        distances, 1e-6
    ) ** power

    interpolated = (
        np.sum(weights * values[indices], axis=1)
        / np.sum(weights, axis=1)
    )

    raster = interpolated.reshape(
        height, width
    )

    # Mask areas without valid source coverage.
    coverage = valid.geometry.union_all()

    mask = geometry_mask(
        [coverage],
        out_shape=(height, width),
        transform=transform,
        invert=True
    )

    raster[~mask] = np.nan

    return raster, transform
