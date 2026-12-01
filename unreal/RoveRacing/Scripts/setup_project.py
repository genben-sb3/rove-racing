"""
Rove Racing - one-time editor setup.

Run inside the Unreal Editor (Python plugin is enabled by the project):
    Tools > Execute Python Script...  ->  Scripts/setup_project.py
or in the Output Log (Cmd: Python):  py "<project>/Scripts/setup_project.py"

It is safe to run again (assets are updated in place).

1. creates master materials + material instances in /Game/Rove/Materials
   (track surfaces, scenery and every car material slot from the Blender export)
2. imports the car parts from  <project>/ThirdParty/rove_car_export/*.fbx  into /Game/Rove/Car,
   enables Nanite and assigns the car materials by slot name
   (create that folder with tools/blender/rove_prepare_car.py; skipped if missing ->
   the game then uses a placeholder car)
3. creates and saves the level /Game/Rove/Maps/Race (empty - the game spawns track, sky and cars)
"""
import os
import unreal

MAT_DIR = "/Game/Rove/Materials"
CAR_DIR = "/Game/Rove/Car"
MAP_PATH = "/Game/Rove/Maps/Race"
FBX_DIR = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), "ThirdParty", "rove_car_export")

asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
mel = unreal.MaterialEditingLibrary
eal = unreal.EditorAssetLibrary


def log(msg):
    unreal.log("[Rove] " + msg)


def ensure_dir(path):
    if not eal.does_directory_exist(path):
        eal.make_directory(path)


def lc(r, g, b, a=1.0):
    return unreal.LinearColor(r, g, b, a)


def mat_prop(*names):
    """Material output pin by enum name, or None if this engine version does not expose it to Python
    (e.g. the clear coat pins MP_CUSTOM_DATA0/1 are hidden in UE 5.8)."""
    for n in names:
        if hasattr(unreal.MaterialProperty, n):
            return getattr(unreal.MaterialProperty, n)
    return None


def connect_prop(mat, make_expr, *names):
    """Create the expression and wire it to the output pin - skipped with a log line if the pin is missing."""
    prop = mat_prop(*names)
    if prop is None:
        log(f"note: material pin {names[0]} not available in this Unreal version - using the default value")
        return None
    expr = make_expr()
    mel.connect_material_property(expr, "", prop)
    return expr


# ----------------------------------------------------------------------------- master materials
def new_material(name):
    path = f"{MAT_DIR}/{name}"
    if eal.does_asset_exist(path):
        mat = eal.load_asset(path)
        mel.delete_all_material_expressions(mat)
        return mat
    return asset_tools.create_asset(name, MAT_DIR, unreal.Material, unreal.MaterialFactoryNew())


def vec_param(mat, name, default, x, y):
    e = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, x, y)
    e.set_editor_property("parameter_name", name)
    e.set_editor_property("default_value", default)
    return e


def scalar_param(mat, name, default, x, y):
    e = mel.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, x, y)
    e.set_editor_property("parameter_name", name)
    e.set_editor_property("default_value", default)
    return e


def color_with_variation(mat):
    """Color * lerp(1, worldNoise, Variation) - breaks up large flat surfaces."""
    col = vec_param(mat, "Color", lc(0.5, 0.5, 0.5), -900, -200)
    noise = mel.create_material_expression(mat, unreal.MaterialExpressionNoise, -900, 0)
    noise.set_editor_property("scale", 0.004)
    noise.set_editor_property("levels", 5)
    noise.set_editor_property("output_min", 0.7)
    noise.set_editor_property("output_max", 1.3)
    one = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -700, 80)
    one.set_editor_property("r", 1.0)
    var = scalar_param(mat, "Variation", 0.0, -700, 160)
    lerp = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -500, 40)
    mel.connect_material_expressions(one, "", lerp, "A")
    mel.connect_material_expressions(noise, "", lerp, "B")
    mel.connect_material_expressions(var, "", lerp, "Alpha")
    mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -300, -100)
    mel.connect_material_expressions(col, "", mul, "A")
    mel.connect_material_expressions(lerp, "", mul, "B")
    return col, mul


def build_surface():
    mat = new_material("M_RoveSurface")
    _, mul = color_with_variation(mat)
    mel.connect_material_property(mul, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(scalar_param(mat, "Roughness", 0.8, -400, 200), "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(scalar_param(mat, "Metallic", 0.0, -400, 300), "", unreal.MaterialProperty.MP_METALLIC)
    mel.connect_material_property(scalar_param(mat, "Specular", 0.5, -400, 400), "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(mat)
    return mat


def build_paint():
    mat = new_material("M_RovePaint")
    if hasattr(unreal.MaterialShadingModel, "MSM_CLEAR_COAT"):
        mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_CLEAR_COAT)
    col = vec_param(mat, "Color", lc(0.05, 0.25, 1.0), -400, -100)
    mel.connect_material_property(col, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(scalar_param(mat, "Roughness", 0.3, -400, 100), "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(scalar_param(mat, "Metallic", 0.15, -400, 200), "", unreal.MaterialProperty.MP_METALLIC)
    connect_prop(mat, lambda: scalar_param(mat, "ClearCoat", 1.0, -400, 300), "MP_CUSTOM_DATA0", "MP_CUSTOM_DATA_0", "MP_CLEAR_COAT")
    connect_prop(mat, lambda: scalar_param(mat, "ClearCoatRoughness", 0.04, -400, 400), "MP_CUSTOM_DATA1", "MP_CUSTOM_DATA_1", "MP_CLEAR_COAT_ROUGHNESS")
    mel.recompile_material(mat)
    return mat


def build_emissive():
    mat = new_material("M_RoveEmissive")
    col = vec_param(mat, "Color", lc(1, 0.05, 0.02), -600, 0)
    inten = scalar_param(mat, "Intensity", 20.0, -600, 150)
    mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -300, 50)
    mel.connect_material_expressions(col, "", mul, "A")
    mel.connect_material_expressions(inten, "", mul, "B")
    mel.connect_material_property(mul, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.connect_material_property(col, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.recompile_material(mat)
    return mat


def build_glass():
    mat = new_material("M_RoveGlass")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mel.connect_material_property(vec_param(mat, "Color", lc(0.8, 0.8, 0.85), -400, 0), "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(scalar_param(mat, "Opacity", 0.25, -400, 150), "", unreal.MaterialProperty.MP_OPACITY)
    mel.connect_material_property(scalar_param(mat, "Roughness", 0.05, -400, 250), "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(scalar_param(mat, "Specular", 1.0, -400, 350), "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(mat)
    return mat


def instance(name, parent, color, **scalars):
    path = f"{MAT_DIR}/{name}"
    mi = eal.load_asset(path) if eal.does_asset_exist(path) else asset_tools.create_asset(
        name, MAT_DIR, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mel.set_material_instance_parent(mi, parent)
    mel.set_material_instance_vector_parameter_value(mi, "Color", color)
    for k, v in scalars.items():
        mel.set_material_instance_scalar_parameter_value(mi, k, v)
    eal.save_loaded_asset(mi)
    return mi


ensure_dir(MAT_DIR)
SURF, PAINT, EMIS, GLASS = build_surface(), build_paint(), build_emissive(), build_glass()
for m in (SURF, PAINT, EMIS, GLASS):
    eal.save_loaded_asset(m)

# track + scenery (names are loaded by ARoveTrackActor)
instance("MI_Asphalt", SURF, lc(0.03, 0.03, 0.034), Roughness=0.82, Variation=0.35)
instance("MI_PitLane", SURF, lc(0.045, 0.045, 0.05), Roughness=0.75, Variation=0.25)
instance("MI_Grass", SURF, lc(0.045, 0.12, 0.025), Roughness=0.95, Variation=0.6, Specular=0.3)
instance("MI_Gravel", SURF, lc(0.36, 0.31, 0.23), Roughness=1.0, Variation=0.5)
instance("MI_CurbRed", SURF, lc(0.6, 0.02, 0.015), Roughness=0.5, Variation=0.1)
instance("MI_CurbWhite", SURF, lc(0.8, 0.8, 0.8), Roughness=0.5, Variation=0.1)
instance("MI_Line", SURF, lc(0.85, 0.85, 0.85), Roughness=0.6, Variation=0.05)
instance("MI_Barrier", SURF, lc(0.6, 0.62, 0.65), Roughness=0.35, Metallic=0.8, Variation=0.15)
instance("MI_Concrete", SURF, lc(0.55, 0.55, 0.53), Roughness=0.9, Variation=0.3)
instance("MI_Garage", SURF, lc(0.72, 0.74, 0.78), Roughness=0.6, Variation=0.1)
instance("MI_Bark", SURF, lc(0.1, 0.06, 0.035), Roughness=1.0, Variation=0.3)
instance("MI_Foliage", SURF, lc(0.03, 0.1, 0.03), Roughness=0.9, Variation=0.5, Specular=0.25)

# car slots (slot name from the Blender export -> material instance)
CAR_MATERIALS = {
    "M_Paint": instance("MI_Car_Paint", PAINT, lc(0.05, 0.25, 1.0)),
    "M_PaintAccent": instance("MI_Car_PaintAccent", PAINT, lc(0.9, 0.9, 0.9)),
    "M_Carbon": instance("MI_Car_Carbon", PAINT, lc(0.018, 0.018, 0.02), Roughness=0.35, Metallic=0.0, ClearCoat=0.8),
    "M_CarbonMatte": instance("MI_Car_CarbonMatte", SURF, lc(0.022, 0.022, 0.024), Roughness=0.6),
    "M_Rim": instance("MI_Car_Rim", SURF, lc(0.05, 0.05, 0.055), Roughness=0.3, Metallic=0.9),
    "M_Tyre": instance("MI_Car_Tyre", SURF, lc(0.025, 0.025, 0.025), Roughness=0.88, Specular=0.3),
    "M_Rubber": instance("MI_Car_Rubber", SURF, lc(0.015, 0.015, 0.015), Roughness=0.8),
    "M_Metal": instance("MI_Car_Metal", SURF, lc(0.6, 0.6, 0.62), Roughness=0.35, Metallic=1.0),
    "M_Chrome": instance("MI_Car_Chrome", SURF, lc(0.95, 0.95, 0.95), Roughness=0.05, Metallic=1.0),
    "M_PlasticBlack": instance("MI_Car_PlasticBlack", SURF, lc(0.02, 0.02, 0.02), Roughness=0.5),
    "M_PlasticWhite": instance("MI_Car_PlasticWhite", SURF, lc(0.8, 0.8, 0.8), Roughness=0.5),
    "M_Glass": instance("MI_Car_Glass", GLASS, lc(0.8, 0.8, 0.85)),
    "M_Visor": instance("MI_Car_Visor", GLASS, lc(0.05, 0.05, 0.07), Opacity=0.7),
    "M_LightRed": instance("MI_Car_LightRed", EMIS, lc(1.0, 0.03, 0.01), Intensity=40.0),
    "M_Display": instance("MI_Car_Display", EMIS, lc(0.1, 0.4, 0.9), Intensity=6.0),
    "M_LED": instance("MI_Car_LED", EMIS, lc(0.2, 1.0, 0.3), Intensity=12.0),
    "M_Suit": instance("MI_Car_Suit", SURF, lc(0.05, 0.25, 1.0), Roughness=0.75),
    "M_Leather": instance("MI_Car_Leather", SURF, lc(0.03, 0.03, 0.03), Roughness=0.6),
    "M_Fabric": instance("MI_Car_Fabric", SURF, lc(0.07, 0.07, 0.08), Roughness=0.95),
    "M_Helmet": instance("MI_Car_Helmet", PAINT, lc(0.9, 0.9, 0.9)),
}
log("materials ready")


# ----------------------------------------------------------------------------- car import
def import_car():
    if not os.path.isdir(FBX_DIR):
        log(f"car FBX folder not found: {FBX_DIR}  -> skipping car import (placeholder car will be used)")
        return
    ensure_dir(CAR_DIR)
    files = sorted(f for f in os.listdir(FBX_DIR) if f.lower().endswith(".fbx"))
    tasks = []
    for f in files:
        t = unreal.AssetImportTask()
        t.set_editor_property("filename", os.path.join(FBX_DIR, f))
        t.set_editor_property("destination_path", CAR_DIR)
        t.set_editor_property("destination_name", os.path.splitext(f)[0])
        t.set_editor_property("replace_existing", True)
        t.set_editor_property("automated", True)
        t.set_editor_property("save", True)
        tasks.append(t)
    log(f"importing {len(tasks)} car parts from {FBX_DIR} (this can take a few minutes) ...")
    asset_tools.import_asset_tasks(tasks)

    for f in files:
        name = os.path.splitext(f)[0]
        path = f"{CAR_DIR}/{name}"
        sm = eal.load_asset(path)
        if not isinstance(sm, unreal.StaticMesh):
            # some importers put the mesh in a sub folder or add a prefix - search for it
            found = [a for a in eal.list_assets(CAR_DIR, recursive=True) if a.split(".")[-1] == name]
            sm = eal.load_asset(found[0]) if found else None
        if not isinstance(sm, unreal.StaticMesh):
            unreal.log_warning(f"[Rove] could not find imported mesh {name}")
            continue
        # Nanite for the dense body / wheel meshes
        nanite = sm.get_editor_property("nanite_settings")
        nanite.set_editor_property("enabled", True)
        sm.set_editor_property("nanite_settings", nanite)
        # materials by slot name
        mats = sm.get_editor_property("static_materials")
        for m in mats:
            slot = str(m.get_editor_property("material_slot_name"))
            key = next((k for k in sorted(CAR_MATERIALS, key=len, reverse=True) if slot.startswith(k)), None)
            if key:
                m.set_editor_property("material_interface", CAR_MATERIALS[key])
        sm.set_editor_property("static_materials", mats)
        eal.save_loaded_asset(sm)
        size = sm.get_bounding_box()
        ext = size.max - size.min
        log(f"{name:18s} size {ext.x:7.1f} x {ext.y:7.1f} x {ext.z:7.1f} cm, {len(mats)} material slots")
        if name == "SM_Body":
            if ext.x < 50:
                unreal.log_warning("[Rove] SM_Body looks 100x too small - check the FBX import scale")
            elif ext.y > ext.x:
                unreal.log_warning("[Rove] SM_Body is longer in Y than in X - the car is rotated 90 deg (tell Claude)")
    log("car imported")


import_car()


# ----------------------------------------------------------------------------- level
def make_level():
    if eal.does_asset_exist(MAP_PATH):
        log(f"level {MAP_PATH} already exists")
        return
    ensure_dir("/Game/Rove/Maps")
    # works in the full editor and when run headless via -ExecutePythonScript
    try:
        world = unreal.EditorLoadingAndSavingUtils.new_blank_map(False)
        unreal.EditorLoadingAndSavingUtils.save_map(world, MAP_PATH)
    except Exception as e:  # older API fallback
        unreal.log_warning(f"[Rove] new_blank_map failed ({e}), trying LevelEditorSubsystem")
        les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        les.new_level(MAP_PATH)
        les.save_current_level()
    log(f"created level {MAP_PATH} (empty - the game builds track, sky and cars at runtime)")


make_level()
log("setup finished")
