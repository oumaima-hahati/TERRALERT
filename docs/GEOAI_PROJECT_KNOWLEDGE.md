# TERRALERT platform knowledge

## Overview

TERRALERT is a research-oriented multihazard
monitoring and forecasting platform for 11 communes
in the Tangier-Assilah study area.

It combines GIS, PostGIS, machine learning,
weather products and automated data pipelines.

## Flood forecasts

The hybrid flood model combines machine-learning
scores, rainfall indicators and GIS susceptibility.

Its experimental hazard index is not a calibrated
flood probability or a validated inundation boundary.

## 3D hydraulic simulation

The 3D simulation illustrates flood scenarios
using GIS terrain data from Dar Chaoui.

Rainfall, infiltration and drainage area are used
to estimate effective rainfall, runoff volume and
mean incoming discharge.

Manning's equation is used to estimate normal
flow depth for an assumed rectangular river section.

The calculation considers:
- River width
- Riverbed slope
- Flow resistance
- Hydraulic radius
- Incoming water discharge

The calculated water depth drives the illustrative
3D water level and building exposure visualization.

Increasing river width generally decreases normal
depth for the same incoming discharge.

Increasing riverbed slope generally increases
velocity and decreases normal depth.

The simulation is illustrative, not a validated
hydrodynamic model or operational flood forecast.

The 3D simulation is independent of the operational
hybrid flood forecasting model.

## Verified hydraulic equations

Manning equation in SI units:

V = (1/n) * R^(2/3) * S^(1/2)

Q = A * V

R = A/P

V: mean water velocity (m/s)
Q: discharge (m3/s)
n: Manning roughness coefficient
R: hydraulic radius (m)
S: energy slope (dimensionless)
A: wetted cross-sectional area (m2)
P: wetted perimeter (m)

For an assumed rectangular river section:

A = width * depth
P = width + 2 * depth

The equations assume steady uniform flow.

## Hazard and risk

Hazard describes a potentially damaging phenomenon,
including its intensity, frequency and probability.

Risk concerns potential losses arising from hazard,
exposure, vulnerability and capacity.

Reference:
https://www.undrr.org/terminology/disaster-risk

Rainfall alone cannot establish that one commune
has greater flood risk than another.

Historical climate statistics are not flood
probabilities or operational warnings.
