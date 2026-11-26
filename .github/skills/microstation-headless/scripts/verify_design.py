import importlib
import json
import math
import os
import re


ATTEMPT_DIR = os.path.dirname(os.path.realpath(os.path.abspath(__file__)))
RUNTIME_MODULES = (
    "MSPyBentley", "MSPyBentleyGeom", "MSPyECObjects",
    "MSPyDgnPlatform", "MSPyDgnView", "MSPyMstnPlatform",
)


def diagnostic(error):
    text = "{}: {}".format(type(error).__name__, error)
    text = re.sub(r"(?:[A-Za-z]:[\\/]|\\\\|/)[^\r\n'\"<>|]*", "<path>", text)
    return text.encode("utf-8", errors="replace")[:4096].decode("utf-8", errors="ignore")


def gcs_origin(geom, gcs):
    try:
        geo = geom.GeoPoint()
        status = gcs.LatLongFromUors(geo, geom.DPoint3d(0.0, 0.0, 0.0))
        latitude, longitude = float(geo.latitude), float(geo.longitude)
        if (status != geom.ReprojectStatus.eREPROJECT_Success
                or not (math.isfinite(latitude) and math.isfinite(longitude))):
            return {"gcsOriginError": "LatLongFromUors failed: {!r}".format(status)[:200]}
        return {"gcsOriginLatLong": {"latitude": latitude, "longitude": longitude}}
    except Exception as error:
        return {"gcsOriginError": diagnostic(error)}


def main():
    report = {
        "ok": False, "elementCount": 0, "has3dGraphic": False,
        "rangeMeters": {"x": 0.0, "y": 0.0, "z": 0.0},
    }
    try:
        loaded = {name: importlib.import_module(name) for name in RUNTIME_MODULES}
        session = loaded["MSPyMstnPlatform"].ISessionMgr
        model_ref = session.ActiveDgnModelRef
        model = model_ref.GetDgnModel()
        dgn_file = session.GetActiveDgnFile()
        if model.GetModelId() != dgn_file.GetDefaultModelId():
            return
        if not model_ref.Is3d():
            raise RuntimeError("default model must be 3D")
        uor = float(model.GetModelInfo().GetUorPerMeter())
        if not math.isfinite(uor) or uor <= 0:
            raise RuntimeError("invalid UOR per metre")
        low = None
        high = None
        system_names = ["Podium", "Tower Massing", "Floor Slabs", "Curtain Wall", "Mullions",
                        "Major Terraces", "Stepped Terraces", "Parapets", "Vegetation Proxies"]
        level_cache = dgn_file.GetLevelCache()
        system_ids = {}
        for name in system_names:
            level = level_cache.GetLevelByName(name)
            if level.IsValid():
                system_ids[int(level.GetLevelId())] = name
        system_counts = {name: 0 for name in system_ids.values()}
        preview = []
        unique_bounds = set()
        duplicates = 0
        for element in model.GetGraphicElements():
            report["elementCount"] += 1
            handle = loaded["MSPyDgnPlatform"].EditElementHandle(element, model_ref)
            if not handle.IsValid():
                raise RuntimeError("invalid graphic element")
            bounds = loaded["MSPyBentleyGeom"].DRange3d()
            status = handle.GetDisplayHandler().CalcElementRange(handle, bounds, None)
            if status is None or (not status if isinstance(status, bool) else int(status) != 0):
                raise RuntimeError("CalcElementRange failed: {!r}".format(status))
            element_low = [float(bounds.low.x), float(bounds.low.y), float(bounds.low.z)]
            element_high = [float(bounds.high.x), float(bounds.high.y), float(bounds.high.z)]
            if not all(math.isfinite(value) for value in element_low + element_high):
                raise RuntimeError("non-finite graphic element range")
            if any(start > end for start, end in zip(element_low, element_high)):
                continue
            low = element_low if low is None else [min(start, end) for start, end in zip(low, element_low)]
            high = element_high if high is None else [max(start, end) for start, end in zip(high, element_high)]
            if len(system_ids) == len(system_names):
                properties = loaded["MSPyDgnPlatform"].ElementPropertiesGetter(handle)
                system = system_ids.get(int(properties.GetLevel()), "Other")
                system_counts[system] = system_counts.get(system, 0) + 1
                box_low = [value / uor for value in element_low]
                box_high = [value / uor for value in element_high]
                key = tuple(round(value, 6) for value in box_low + box_high)
                duplicates += key in unique_bounds
                unique_bounds.add(key)
                preview.append({"low": box_low, "high": box_high, "system": system,
                                "transparency": float(properties.GetTransparency()), "type": int(handle.GetElementType())})
        if low is not None:
            dimensions = [(end - start) / uor for start, end in zip(low, high)]
            if not all(math.isfinite(value) for value in dimensions):
                raise RuntimeError("non-finite model range")
            report.update({
                "ok": True, "has3dGraphic": True,
                "rangeMeters": dict(zip(("x", "y", "z"), dimensions)),
                "boundsMeters": {"low": [value / uor for value in low], "high": [value / uor for value in high]},
            })
        # Reported for every job; only the reference tower below requires a GCS to pass.
        gcs_type = next(getattr(module, "DgnGCS") for module in loaded.values() if hasattr(module, "DgnGCS"))
        gcs = gcs_type.FromModel(model_ref, True)
        report.update({"gcsPresent": gcs is not None, "gcsName": gcs.GetName() if gcs is not None else None})
        if gcs is not None:
            report.update(gcs_origin(loaded["MSPyBentleyGeom"], gcs))
        if len(system_ids) == len(system_names):
            overlap_pairs = []
            active = []
            for record in sorted(preview, key=lambda item: item["low"][2]):
                active = [item for item in active if item["high"][2] > record["low"][2] + 0.00001]
                for other in active:
                    if all(min(record["high"][axis], other["high"][axis]) - max(record["low"][axis], other["low"][axis]) > 0.00001 for axis in range(3)):
                        if len(overlap_pairs) < 20:
                            overlap_pairs.append({"first": record, "second": other})
                active.append(record)
            view = dgn_file.GetViewGroups().GetActive().GetViewInfo(0)
            report.update({"systems": system_counts, "duplicateBounds": duplicates,
                           "overlapPairs": overlap_pairs, "gcsPresent": gcs is not None,
                           "gcsName": gcs.GetName() if gcs is not None else None,
                           "isometricRotationSaved": not view.GetRotation().IsIdentity(),
                           "allNativeBoxPrimitives": all(item["type"] == 19 for item in preview)})
            report["ok"] = (report["ok"] and duplicates == 0 and not overlap_pairs and gcs is not None
                            and report["isometricRotationSaved"] and report["allNativeBoxPrimitives"]
                            and all(system_counts.get(name, 0) > 0 for name in system_names))
            with open(os.path.join(ATTEMPT_DIR, "geometry-preview.json"), "w", encoding="utf-8") as stream:
                json.dump({"source": "Independently reopened DGN native box ranges", "boxes": preview}, stream, allow_nan=False)
    except BaseException as error:
        report["ok"] = False
        report["error"] = diagnostic(error)
    result_path = os.path.join(ATTEMPT_DIR, "verify.json")
    temp_path = result_path + ".tmp"
    with open(temp_path, "wb") as stream:
        stream.write(json.dumps(report, ensure_ascii=True, allow_nan=False).encode("utf-8"))
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temp_path, result_path)


main()