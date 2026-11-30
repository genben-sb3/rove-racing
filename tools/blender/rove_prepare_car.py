"""
Rove Racing - prepare the "F1 2022 Monopost" Blender model for Unreal Engine.

The source model (by Peter Kiss, CC BY-NC-SA, not redistributable) is NOT part of
this repository. Download it yourself, then run (Blender 4.2+):

    blender -b "F1-2022-Monopost-3D-Model/Blender.blend" --python tools/blender/rove_prepare_car.py -- --out "unreal/RoveRacing/ThirdParty/rove_car_export" [--preview]

The Unreal setup script (unreal/RoveRacing/Scripts/setup_project.py) imports from exactly that folder.

What it does
  * drops scene props, rig widgets, hidden helper objects and every branded asset
    (Ferrari logo + dashboard image, real driver helmet texture, Pirelli sidewall, stickers)
  * splits the car into parts that move independently in the game:
        SM_Body, SM_Driver, SM_SteeringWheel, SM_DRSFlap,
        SM_Wheel_FL/FR/RL/RR  (spin + steer),  SM_Hub_FL/FR/RL/RR  (steer only)
    each part has its pivot at the point it rotates around
  * maps the 59 original materials onto a small set of Unreal material slots
    (M_Paint = team colour, M_PaintAccent = team accent, M_Carbon, M_Tyre, ...)
  * rotates the car so that it faces +X with +Z up (Unreal convention), 1 unit = 1 m
  * exports one FBX per part (no textures) plus car_meta.json with the pivot positions
    in Unreal coordinates (cm, X forward, Y right, Z up)
  * --preview renders a few Cycles images in a team livery for a quick visual check
"""
import bpy
import bmesh
import json
import math
import os
import sys
from mathutils import Matrix, Vector

# ----------------------------------------------------------------------------- args
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[argv.index("--out") + 1]) if "--out" in argv else os.path.abspath("rove_car_export")
PREVIEW = "--preview" in argv
PREVIEW_ONLY = "--preview-only" in argv
os.makedirs(OUT, exist_ok=True)
log = lambda *a: print("[rove]", *a, flush=True)

# ----------------------------------------------------------------------------- classification
CORNERS = {"FL": ".Ft.L", "FR": ".Ft.R", "RL": ".Bk.L", "RR": ".Bk.R"}
EXCLUDE_NAMES = {"ground", "Camera", "Area", "car_driving_path", "light_half_sphere", "bee+_logo_grey-01"}
EXCLUDE_COLLECTIONS = {"simple_scene", "racer_Widgets"}

# objects whose "Carbon Fiber Procedural" faces get the team colour / accent colour
PAINT_OBJECTS = {"body_object", "mirror_main_body_at01", "fl_wheel_cover_front_new", "fr_wheel_cover_front_new",
                 "rl_wheel_cover_rear_new", "rr_wheel_cover_rear_new"}
ACCENT_OBJECTS = {"front_wing_mixer", "rear_wing_no_mod", "rear_wing_no_mod._drs", "rear_wing_drs_flap_sides"}

# canonical Unreal materials: name -> preview look (base colour, metallic, roughness, emission)
CANON = {
    "M_Paint":        ((0.05, 0.25, 1.0), 0.0, 0.25, None),
    "M_PaintAccent":  ((0.95, 0.95, 0.95), 0.0, 0.3, None),
    "M_Carbon":       ((0.025, 0.025, 0.028), 0.0, 0.18, None),
    "M_CarbonMatte":  ((0.03, 0.03, 0.032), 0.0, 0.55, None),
    "M_Rim":          ((0.06, 0.06, 0.07), 0.9, 0.3, None),
    "M_Tyre":         ((0.035, 0.035, 0.035), 0.0, 0.85, None),
    "M_Rubber":       ((0.02, 0.02, 0.02), 0.0, 0.8, None),
    "M_Metal":        ((0.6, 0.6, 0.62), 1.0, 0.35, None),
    "M_Chrome":       ((0.95, 0.95, 0.95), 1.0, 0.05, None),
    "M_PlasticBlack": ((0.02, 0.02, 0.02), 0.0, 0.5, None),
    "M_PlasticWhite": ((0.8, 0.8, 0.8), 0.0, 0.5, None),
    "M_Glass":        ((0.8, 0.8, 0.8), 0.0, 0.02, None),
    "M_Visor":        ((0.05, 0.05, 0.06), 0.3, 0.05, None),
    "M_LightRed":     ((1.0, 0.02, 0.01), 0.0, 0.4, (1.0, 0.02, 0.01)),
    "M_Display":      ((0.02, 0.05, 0.08), 0.0, 0.2, (0.1, 0.4, 0.8)),
    "M_LED":          ((0.2, 0.9, 0.3), 0.0, 0.3, (0.2, 0.9, 0.3)),
    "M_Suit":         ((0.05, 0.25, 1.0), 0.0, 0.7, None),
    "M_Leather":      ((0.03, 0.03, 0.03), 0.0, 0.6, None),
    "M_Fabric":       ((0.08, 0.08, 0.09), 0.0, 0.9, None),
    "M_Helmet":       ((0.95, 0.95, 0.95), 0.0, 0.15, None),
}


def canon_material(mat_name, obj_name):
    n = (mat_name or "").lower()
    if "carbon fiber procedural" in n:
        if obj_name in PAINT_OBJECTS:
            return "M_Paint"
        if obj_name in ACCENT_OBJECTS:
            return "M_PaintAccent"
        return "M_Carbon"
    if "fabric_seatbelts" in n:
        return "M_Fabric"
    if "carbon" in n:
        return "M_CarbonMatte" if "rough" in n else "M_Carbon"
    if "tyre" in n:
        return "M_Tyre"
    if "rubber" in n:
        return "M_Rubber"
    if "glossy paint_wheel" in n:
        return "M_Rim"
    if "paint_wheel_cover" in n:
        return "M_Paint"
    if "reflex_yellow" in n:
        return "M_PaintAccent"
    if "degradable metal" in n or "chrome" in n:
        return "M_Chrome"
    if "anodized" in n or "brass" in n or n == "metal":
        return "M_Metal"
    if "translucent plastic" in n:
        return "M_LED"
    if "polycarbonate dark" in n:
        return "M_Visor"
    if "glass" in n or "polycarbonate" in n:
        return "M_Glass"
    if "emmitor" in n:
        return "M_LightRed"
    if "display_screen" in n or "dashboard_screen" in n:
        return "M_Display"
    if "audi_white" in n or "material_map" in n or n == "helmet":
        return "M_Helmet"
    if n == "suit":
        return "M_Suit"
    if "leather" in n or "lather" in n:
        return "M_Leather"
    if "fabric" in n or "felt" in n:
        return "M_Fabric"
    if "plastic_white" in n:
        return "M_PlasticWhite"
    return "M_PlasticBlack"


def ancestors(o):
    p = o.parent
    while p:
        yield p
        p = p.parent


def part_of(o):
    """Which exported part an object belongs to (None = drop)."""
    if o.type != "MESH" or o.name in EXCLUDE_NAMES or o.hide_render:
        return None
    if any(c.name in EXCLUDE_COLLECTIONS for c in o.users_collection):
        return None
    if not o.visible_get():
        return None
    names = [a.name for a in ancestors(o)]
    for k, suf in CORNERS.items():
        if "wheel" + suf in names:
            return "SM_Wheel_" + k
        if "wheelbrake" + suf in names:
            return "SM_Hub_" + k
    if "rig" in names:
        return "SM_Driver"
    if o.parent and o.parent.name == "steering_and_drs" and o.parent_type == "BONE":
        if o.parent_bone == "steering_wheel":
            return "SM_SteeringWheel"
        if o.parent_bone == "drs_wing":
            return "SM_DRSFlap"
    if "Car Rig" in names:
        return "SM_Body"
    return None


# ----------------------------------------------------------------------------- frames
scene = bpy.context.scene
depsgraph = bpy.context.evaluated_depsgraph_get()
obj = bpy.data.objects

wheel_ctr = {k: obj["wheel" + suf].matrix_world.translation.copy() for k, suf in CORNERS.items()}
tyre_r = max(obj["wheel.Ft.L_object"].dimensions) / 2
tyre_r_rear = max(obj["wheel.Bk.L_object"].dimensions) / 2
origin = Vector((sum(v.x for v in wheel_ctr.values()) / 4, sum(v.y for v in wheel_ctr.values()) / 4,
                 min(v.z for v in wheel_ctr.values()) - tyre_r))
# Blender model faces -Y. Rotate +90 deg about Z so it faces +X; Unreal then gets X forward.
R = Matrix.Rotation(math.radians(90), 4, "Z")
TO_CAR = R @ Matrix.Translation(-origin)


def to_car(v):
    return TO_CAR @ v


def ue(v_car):
    """Car-space metres (X fwd, Y left, Z up; right-handed) -> Unreal cm (X fwd, Y right, Z up)."""
    return [round(v_car.x * 100, 2), round(-v_car.y * 100, 2), round(v_car.z * 100, 2)]


def bone_frame(arm_name, bone):
    arm = obj[arm_name]
    pb = arm.pose.bones[bone]
    m = arm.matrix_world @ pb.matrix
    head = m.translation.copy()
    axes = [(m.to_3x3() @ Vector(a)).normalized() for a in ((1, 0, 0), (0, 1, 0), (0, 0, 1))]
    return head, axes


pivots = {}
for k in CORNERS:
    pivots["SM_Wheel_" + k] = wheel_ctr[k]
    pivots["SM_Hub_" + k] = wheel_ctr[k]
sw_head, sw_axes = bone_frame("steering_and_drs", "steering_wheel")
drs_head, drs_axes = bone_frame("steering_and_drs", "drs_wing")
pivots["SM_SteeringWheel"] = sw_head
pivots["SM_DRSFlap"] = drs_head
pivots["SM_Body"] = origin
pivots["SM_Driver"] = origin

# ----------------------------------------------------------------------------- canonical materials
for name, (col, met, rough, emis) in CANON.items():
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*col, 1)
    bsdf.inputs["Metallic"].default_value = met
    bsdf.inputs["Roughness"].default_value = rough
    if name == "M_Paint" or name == "M_PaintAccent":
        bsdf.inputs["Coat Weight"].default_value = 1.0
        bsdf.inputs["Coat Roughness"].default_value = 0.03
    if name in ("M_Glass", "M_Visor"):
        bsdf.inputs["Transmission Weight"].default_value = 0.9
    if emis:
        bsdf.inputs["Emission Color"].default_value = (*emis, 1)
        bsdf.inputs["Emission Strength"].default_value = 4.0
    nt.links.new(bsdf.outputs[0], out.inputs[0])

# ----------------------------------------------------------------------------- build parts
groups = {}
for o in list(obj):
    p = part_of(o)
    if p:
        groups.setdefault(p, []).append(o)
log("parts:", {k: len(v) for k, v in sorted(groups.items())})

built = {}
for part, objs in sorted(groups.items()):
    bm = bmesh.new()
    slot_names = []
    for o in objs:
        oe = o.evaluated_get(depsgraph)
        me = bpy.data.meshes.new_from_object(oe, preserve_all_data_layers=False, depsgraph=depsgraph)
        piv = pivots[part]
        me.transform(R @ Matrix.Translation(-piv) @ o.matrix_world)
        if o.matrix_world.determinant() < 0:
            me.flip_normals()
        # remap material indices onto canonical slots
        local = [canon_material(s.material.name if s.material else "", o.name) for s in o.material_slots] or ["M_PlasticBlack"]
        remap = []
        for cn in local:
            if cn not in slot_names:
                slot_names.append(cn)
            remap.append(slot_names.index(cn))
        for poly in me.polygons:
            poly.material_index = remap[min(poly.material_index, len(remap) - 1)]
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    mesh = bpy.data.meshes.new(part)
    bm.to_mesh(mesh)
    bm.free()
    for cn in slot_names:
        mesh.materials.append(bpy.data.materials[cn])
    new = bpy.data.objects.new(part, mesh)
    built[part] = new
    log(f"{part:18} objects={len(objs):3d} tris={sum(len(p.vertices) - 2 for p in mesh.polygons):8d} slots={slot_names}")

# move built parts into a clean scene
clean = bpy.data.scenes.new("RoveExport")
for part, o in built.items():
    clean.collection.objects.link(o)
clean_vl = clean.view_layers[0]

# ----------------------------------------------------------------------------- metadata
dims = {}
for part, o in built.items():
    xs = [v.co.x for v in o.data.vertices]; ys = [v.co.y for v in o.data.vertices]; zs = [v.co.z for v in o.data.vertices]
    dims[part] = [round((max(xs) - min(xs)) * 100, 1), round((max(ys) - min(ys)) * 100, 1), round((max(zs) - min(zs)) * 100, 1)] if xs else [0, 0, 0]
meta = {
    "source": "F1 2022 Monopost by Peter Kiss (CC BY-NC-SA) - not redistributable",
    "units": "Unreal cm, X forward, Y right, Z up; car origin = ground, centred between the axles",
    "pivots": {k: ue(to_car(v)) for k, v in pivots.items()},
    "tyre_radius_front_cm": round(tyre_r * 100, 2),
    "tyre_radius_rear_cm": round(tyre_r_rear * 100, 2),
    "wheelbase_cm": round(abs(wheel_ctr["FL"].y - wheel_ctr["RL"].y) * 100, 1),
    "track_front_cm": round(abs(wheel_ctr["FL"].x - wheel_ctr["FR"].x) * 100, 1),
    "track_rear_cm": round(abs(wheel_ctr["RL"].x - wheel_ctr["RR"].x) * 100, 1),
    "steering_axis_ue": ue(R.to_3x3() @ sw_axes[1]),
    "drs_axis_ue": ue(R.to_3x3() @ drs_axes[0]),
    "part_size_cm": dims,
    "materials": list(CANON.keys()),
}
with open(os.path.join(OUT, "car_meta.json"), "w") as f:
    json.dump(meta, f, indent=2)
log("meta written", json.dumps({k: meta[k] for k in ("pivots", "wheelbase_cm", "track_front_cm", "tyre_radius_front_cm")}))

# ----------------------------------------------------------------------------- export
if not PREVIEW_ONLY:
    for part, o in built.items():
        for x in clean.objects:
            x.select_set(False, view_layer=clean_vl)
        o.select_set(True, view_layer=clean_vl)
        path = os.path.join(OUT, part + ".fbx")
        # standard Blender -> Unreal settings: Blender +X stays Unreal +X, Blender +Y becomes Unreal -Y
        with bpy.context.temp_override(scene=clean, view_layer=clean_vl, active_object=o, selected_objects=[o]):
            bpy.ops.export_scene.fbx(
                filepath=path, use_selection=True, object_types={"MESH"}, use_mesh_modifiers=True,
                apply_unit_scale=True, apply_scale_options="FBX_SCALE_ALL",
                mesh_smooth_type="FACE", use_tspace=False, path_mode="STRIP",
                embed_textures=False, add_leaf_bones=False, bake_anim=False)
        log("exported", path, f"{os.path.getsize(path) / 1e6:.1f} MB")

# ----------------------------------------------------------------------------- preview renders
if PREVIEW or PREVIEW_ONLY:
    # assemble the car in its driving pose for the render
    for part, o in built.items():
        o.location = to_car(pivots[part])
    clean.render.engine = "CYCLES"
    clean.cycles.device = "CPU"
    clean.cycles.samples = int(os.environ.get("ROVE_SAMPLES", "48"))
    clean.cycles.use_denoising = True
    clean.render.resolution_x, clean.render.resolution_y = 1280, 720
    clean.render.film_transparent = False
    world = bpy.data.worlds.new("RoveWorld")
    clean.world = world
    world.use_nodes = True
    sky = world.node_tree.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_elevation = math.radians(28)
    sky.sun_rotation = math.radians(200)
    world.node_tree.links.new(sky.outputs[0], world.node_tree.nodes["Background"].inputs[0])
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.35
    # ground
    gmesh = bpy.data.meshes.new("GroundMesh")
    gmesh.from_pydata([(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [], [(0, 1, 2, 3)])
    ground = bpy.data.objects.new("Ground", gmesh)
    gm = bpy.data.materials.new("Ground"); gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.12, 0.12, 0.13, 1)
    gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8
    ground.data.materials.append(gm)
    clean.collection.objects.link(ground)
    cam_data = bpy.data.cameras.new("Cam"); cam_data.lens = 50
    cam = bpy.data.objects.new("Cam", cam_data); clean.collection.objects.link(cam); clean.camera = cam
    shots = {"front34": (5.2, -4.6, 1.6), "side": (0.2, -7.8, 1.0), "rear34": (-5.4, 4.2, 2.0), "top": (0.01, -0.5, 9.5)}
    for name, pos in shots.items():
        cam.location = pos
        d = Vector((0, 0, 0.45)) - Vector(pos)
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        clean.render.filepath = os.path.join(OUT, f"preview_{name}.png")
        bpy.ops.render.render(write_still=True, scene=clean.name)
        log("rendered", clean.render.filepath)

log("done ->", OUT)
