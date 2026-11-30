"""
Blender 4.2 (bpy) headless asset builder + RTX 3060 Cycles turnaround verifier.
Builds all 6 themed landmark GLBs + Wang Ruifeng stylized avatar head GLB with:
- Rounded chamfered toy-diorama geometry (Bevel + Smooth shading)
- Procedural & PIL-generated crisp UV textures (screens, signs, tiles, silicon chip)
- Strictly Y-up (+Y up, +Z front), bottom-center origin (0, 0, 0), applied transforms
- GPU Cycles turnaround sheet rendering (Front / Side / Back / Bottom) for inspection.
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith(".py") else "/root/planet_build"
MODELS_DIR = os.path.join(OUT_DIR, "models")
TEX_DIR = os.path.join(OUT_DIR, "textures")
RENDERS_DIR = os.path.join(OUT_DIR, "turnarounds")
os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(RENDERS_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    # sRGB to linear
    def s2l(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (s2l(r), s2l(g), s2l(b), alpha)


def make_mat(name, color_hex, roughness=0.62, metallic=0.0, emission_hex=None, emission_strength=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_to_rgba(color_hex, alpha)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_hex and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = hex_to_rgba(emission_hex, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "HASHED"
    return mat


def make_textured_mat(name, image_path, roughness=0.42, emission_strength=0.35):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    tex = nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(image_path, check_existing=True)
    img.pack()
    tex.image = img
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if emission_strength > 0:
        links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def generate_textures():
    """Creates crisp 512x512 UI/signage textures embedded inside GLB models."""
    paths = {}

    # 1. Wallstreet Explainer Studio: Complex-plane wave screen
    p = os.path.join(TEX_DIR, "tex_wallstreet.png")
    img = Image.new("RGB", (512, 320), (14, 28, 32))
    dr = ImageDraw.Draw(img)
    for y in range(20, 300, 22):
        pts = [(x, y + int(18 * math.sin(x * 0.025 + y * 0.04))) for x in range(16, 496, 12)]
        dr.line(pts, fill=(46, 152, 198), width=3)
    dr.ellipse((212, 114, 300, 202), outline=(238, 248, 220), width=6)
    dr.rectangle((26, 24, 150, 40), fill=(166, 232, 118))
    dr.rectangle((26, 56, 220, 74), fill=(242, 246, 236))
    img.save(p)
    paths["wallstreet"] = p

    # 2. ServicePilot: RAG & Ticket dashboard screen
    p = os.path.join(TEX_DIR, "tex_servicepilot.png")
    img = Image.new("RGB", (512, 320), (242, 245, 255))
    dr = ImageDraw.Draw(img)
    dr.rectangle((0, 0, 512, 54), fill=(94, 86, 235))
    dr.rounded_rectangle((28, 76, 230, 175), radius=14, fill=(255, 255, 255), outline=(208, 214, 245), width=3)
    dr.rounded_rectangle((252, 76, 484, 175), radius=14, fill=(235, 244, 255), outline=(146, 190, 252), width=3)
    dr.rounded_rectangle((28, 196, 484, 294), radius=14, fill=(255, 255, 255), outline=(208, 214, 245), width=3)
    dr.rectangle((48, 102, 190, 118), fill=(94, 86, 235))
    dr.rectangle((48, 132, 165, 148), fill=(110, 205, 168))
    dr.rectangle((274, 102, 440, 122), fill=(52, 124, 228))
    dr.rectangle((48, 220, 390, 238), fill=(72, 82, 116))
    dr.rectangle((48, 252, 310, 268), fill=(144, 156, 192))
    img.save(p)
    paths["servicepilot"] = p

    # 3. OfferFlow: macOS job-search workspace screen
    p = os.path.join(TEX_DIR, "tex_offerflow.png")
    img = Image.new("RGB", (512, 320), (248, 246, 242))
    dr = ImageDraw.Draw(img)
    dr.rectangle((0, 0, 136, 320), fill=(236, 233, 228))
    for i, col in enumerate([(242, 95, 92), (246, 189, 75), (88, 198, 118)]):
        dr.ellipse((18 + i * 24, 18, 32 + i * 24, 32), fill=col)
    for r in range(4):
        y0 = 64 + r * 56
        dr.rounded_rectangle((158, y0, 486, y0 + 44), radius=10, fill=(255, 255, 255), outline=(224, 219, 210), width=2)
        dr.rounded_rectangle((172, y0 + 11, 220, y0 + 33), radius=6, fill=(76, 154, 242) if r % 2 == 0 else (98, 192, 142))
        dr.rectangle((236, y0 + 14, 410, y0 + 28), fill=(62, 68, 82))
    img.save(p)
    paths["offerflow"] = p

    # 4. FORGE: Readiness 82 & fitness ring board
    p = os.path.join(TEX_DIR, "tex_forge.png")
    img = Image.new("RGB", (512, 320), (24, 28, 34))
    dr = ImageDraw.Draw(img)
    dr.arc((50, 46, 266, 262), start=120, end=410, fill=(255, 118, 72), width=22)
    dr.arc((82, 78, 234, 230), start=140, end=370, fill=(116, 224, 158), width=16)
    for b, h in enumerate([90, 140, 120, 175, 155, 195]):
        x0 = 300 + b * 30
        dr.rounded_rectangle((x0, 260 - h, x0 + 20, 260), radius=6, fill=(255, 138, 82) if b == 5 else (92, 198, 156))
    img.save(p)
    paths["forge"] = p

    # 5. Huang NVIDIA: Emerald GPU wafer trace grid
    p = os.path.join(TEX_DIR, "tex_silicon.png")
    img = Image.new("RGB", (512, 512), (16, 36, 28))
    dr = ImageDraw.Draw(img)
    for k in range(32, 480, 32):
        dr.line([(k, 24), (k, 488)], fill=(48, 168, 96), width=3)
        dr.line([(24, k), (488, k)], fill=(48, 168, 96), width=3)
    dr.rounded_rectangle((132, 132, 380, 380), radius=24, fill=(24, 62, 44), outline=(142, 245, 118), width=8)
    dr.rounded_rectangle((184, 184, 328, 328), radius=14, fill=(118, 235, 96))
    img.save(p)
    paths["silicon"] = p

    return paths


def set_smooth(obj):
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def add_bevel(obj, width=0.04, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.04):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size[0], size[1], size[2])
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        add_bevel(obj, width=bevel, segments=2)
    obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def add_cyl(name, radius, depth, loc, mat, rot=(0, 0, 0), verts=20, bevel=0.02):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    if bevel > 0:
        add_bevel(obj, width=bevel, segments=2)
    obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def add_cone(name, r1, r2, depth, loc, mat, rot=(0, 0, 0), verts=16):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def add_sphere(name, radius, loc, mat, scale=(1, 1, 1), rot=(0, 0, 0), segs=20):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=14, radius=radius, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def add_uv_panel(name, width, height, loc, mat, rot=(0, 0, 0)):
    """Creates a clean front-facing textured plane (facing -Y in Blender => +Z in GLB Y-up)."""
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=loc, rotation=(math.pi / 2 + rot[0], rot[1], rot[2]))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (width, height, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    return obj


def finalize_and_export(glb_path, target_max_dim=None):
    """
    Applies modifiers, joins meshes cleanly (preserving material slots & UVs),
    shifts bottom-center strictly to (0, 0, 0), faces +Y-up/+Z-front in GLB,
    and exports binary GLB.
    Note: Blender uses +Z up and -Y front -> glTF exporter with export_yup=True maps
    Blender +Z -> GLB +Y (up) and Blender -Y -> GLB +Z (front)!
    """
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        bpy.context.view_layer.objects.active = o
        for mod in list(o.modifiers):
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception:
                pass

    # Compute overall bounding box in world coordinates
    min_x = min_y = min_z = 1e9
    max_x = max_y = max_z = -1e9
    for o in objs:
        for corner in o.bound_box:
            wc = o.matrix_world @ Vector(corner)
            min_x = min(min_x, wc.x)
            min_y = min(min_y, wc.y)
            min_z = min(min_z, wc.z)
            max_x = max(max_x, wc.x)
            max_y = max(max_y, wc.y)
            max_z = max(max_z, wc.z)

    cx = (min_x + max_x) * 0.5
    cy = (min_y + max_y) * 0.5
    span = max(max_x - min_x, max_y - min_y, max_z - min_z, 1e-4)
    scale_f = (target_max_dim / span) if target_max_dim else 1.0

    for o in objs:
        o.location.x = (o.location.x - cx) * scale_f
        o.location.y = (o.location.y - cy) * scale_f
        o.location.z = (o.location.z - min_z) * scale_f
        o.scale *= scale_f
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    # Export GLB with Y-up (+Z in Blender -> +Y in GLB, -Y in Blender -> +Z front in GLB)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[EXPORTED] {glb_path} ({os.path.getsize(glb_path) // 1024} KB)")


def render_turnaround_sheet(name, glb_path):
    """
    Re-imports the exported GLB and renders a 2x2 turnaround verification image
    (Front / Side / Back / Bottom) using Cycles GPU on the RTX 3060!
    """
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)

    # Setup Cycles CUDA on RTX 3060
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "CUDA"
    prefs.get_devices()
    for dev in prefs.devices:
        dev.use = (dev.type == "CUDA")
    scene.cycles.device = "GPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 320
    scene.render.resolution_y = 320
    scene.render.image_settings.file_format = "PNG"

    # Soft studio world background
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = hex_to_rgba("#1b1332", 1.0)
    bg.inputs["Strength"].default_value = 0.85

    # Studio key + fill lights
    bpy.ops.object.light_add(type="SUN", location=(5, -5, 8))
    sun = bpy.context.active_object
    sun.data.energy = 3.2
    sun.rotation_euler = (math.radians(48), math.radians(15), math.radians(32))

    bpy.ops.object.light_add(type="AREA", location=(-4, 4, 4))
    fill = bpy.context.active_object
    fill.data.energy = 120
    fill.data.size = 5.0

    # Measure imported model
    objs = [o for o in scene.objects if o.type == "MESH"]
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for c in o.bound_box:
            wc = o.matrix_world @ Vector(c)
            min_v.x = min(min_v.x, wc.x); min_v.y = min(min_v.y, wc.y); min_v.z = min(min_v.z, wc.z)
            max_v.x = max(max_v.x, wc.x); max_v.y = max(max_v.y, wc.y); max_v.z = max(max_v.z, wc.z)
    center = (min_v + max_v) * 0.5
    radius = max((max_v - min_v).length * 0.5, 0.5)
    dist = radius * 2.9

    bpy.ops.object.camera_add()
    cam = bpy.context.active_object
    scene.camera = cam
    cam.data.lens = 48

    # Note: In Blender after glTF import, +Z is up and -Y is front
    views = [
        ("Front", center + Vector((0, -dist, radius * 0.32))),
        ("Side", center + Vector((dist, 0, radius * 0.32))),
        ("Back", center + Vector((0, dist, radius * 0.32))),
        ("Bottom", center + Vector((0, -dist * 0.55, -dist * 0.85))),
    ]

    tiles = []
    for label, pos in views:
        cam.location = pos
        direction = center - cam.location
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        tmp_png = os.path.join(RENDERS_DIR, f"{name}_{label}.png")
        scene.render.filepath = tmp_png
        bpy.ops.render.render(write_still=True)
        tile = Image.open(tmp_png).convert("RGB")
        dr = ImageDraw.Draw(tile)
        dr.rectangle((8, 8, 96, 32), fill=(15, 20, 32))
        dr.text((16, 14), label, fill=(210, 245, 224))
        tiles.append(tile)
        os.remove(tmp_png)

    sheet = Image.new("RGB", (640, 640))
    sheet.paste(tiles[0], (0, 0))
    sheet.paste(tiles[1], (320, 0))
    sheet.paste(tiles[2], (0, 320))
    sheet.paste(tiles[3], (320, 320))
    sheet_path = os.path.join(RENDERS_DIR, f"{name}_turnaround.png")
    sheet.save(sheet_path)
    print(f"[TURNAROUND] {sheet_path}")


# ==============================================================================
# MODEL 1: Stylized Avatar Head (matching Wang Ruifeng's portrait: fluffy dark hair + glasses!)
# ==============================================================================
def build_avatar_head():
    clear_scene()
    m_skin = make_mat("skin", "#ffdec4", roughness=0.58)
    m_hair = make_mat("hair", "#262124", roughness=0.72)
    m_glasses = make_mat("glasses", "#1d2028", roughness=0.35, metallic=0.3)
    m_lens = make_mat("lens", "#e6f5ff", roughness=0.1, metallic=0.1, alpha=0.25)
    m_eye = make_mat("eye", "#1c1a1e", roughness=0.2)
    m_blush = make_mat("blush", "#f4a5a0", roughness=0.7)
    m_mouth = make_mat("mouth", "#c7756a", roughness=0.5)

    # Rounded head base (slightly soft chibi proportion)
    add_sphere("head_base", 0.44, (0, 0, 0.46), m_skin, scale=(1.0, 0.96, 1.02))
    # Ears
    add_sphere("ear_l", 0.1, (-0.42, 0.02, 0.44), m_skin, scale=(0.65, 0.8, 1.0))
    add_sphere("ear_r", 0.1, (0.42, 0.02, 0.44), m_skin, scale=(0.65, 0.8, 1.0))

    # Fluffy layered dark hair dome + parted bangs (front is -Y in Blender!)
    add_sphere("hair_crown", 0.48, (0, 0.05, 0.56), m_hair, scale=(1.04, 1.05, 0.92))
    hair_tufts = [
        (-0.24, -0.34, 0.72, (0.21, 0.18, 0.17), (0.3, 0.2, 0.4)),
        (0.22, -0.35, 0.73, (0.22, 0.17, 0.16), (0.25, -0.25, -0.35)),
        (-0.04, -0.37, 0.78, (0.18, 0.16, 0.15), (0.4, 0.1, 0.15)),
        (0.08, -0.38, 0.75, (0.16, 0.15, 0.14), (0.3, -0.15, -0.2)),
        (-0.38, -0.12, 0.62, (0.15, 0.18, 0.22), (0.0, 0.2, 0.2)),
        (0.38, -0.12, 0.62, (0.15, 0.18, 0.22), (0.0, -0.2, -0.2)),
        (0.0, 0.34, 0.42, (0.38, 0.22, 0.3), (0.1, 0, 0)),
    ]
    for idx, (x, y, z, sc, rt) in enumerate(hair_tufts):
        add_sphere(f"tuft_{idx}", 1.0, (x, y, z), m_hair, scale=sc, rot=rt, segs=14)

    # Eyes & eyebrows (facing -Y)
    for s in (-1, 1):
        add_sphere(f"eye_{s}", 0.048, (s * 0.15, -0.39, 0.46), m_eye, scale=(0.9, 0.6, 1.15))
        add_box(f"brow_{s}", (0.12, 0.03, 0.028), (s * 0.16, -0.40, 0.56), m_hair, rot=(0, 0, -s * 0.08), bevel=0.008)
        add_sphere(f"blush_{s}", 0.055, (s * 0.23, -0.36, 0.36), m_blush, scale=(1.1, 0.4, 0.65))

    # Gentle smile
    add_box("smile", (0.11, 0.025, 0.022), (0, -0.40, 0.30), m_mouth, bevel=0.008)

    # Signature thin black-framed rounded glasses
    for s in (-1, 1):
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.115, minor_radius=0.015, major_segments=22, minor_segments=8,
            location=(s * 0.16, -0.435, 0.46), rotation=(math.pi / 2, 0, 0)
        )
        rim = bpy.context.active_object
        rim.scale = (1.08, 1.0, 0.9)
        bpy.ops.object.transform_apply(scale=True)
        rim.data.materials.append(m_glasses)
        set_smooth(rim)
        # Temple arm
        add_box(f"arm_{s}", (0.018, 0.34, 0.018), (s * 0.29, -0.26, 0.47), m_glasses, bevel=0.004)
    # Bridge
    add_box("bridge", (0.11, 0.02, 0.02), (0, -0.44, 0.48), m_glasses, bevel=0.005)

    glb = os.path.join(MODELS_DIR, "avatar-head.glb")
    finalize_and_export(glb, target_max_dim=1.0)
    return glb


# ==============================================================================
# MODEL 2: Wallstreet Explainer Studio (Cinema Stage + Camera Crane + Complex Plane Wave)
# ==============================================================================
def build_wallstreet_studio(tex):
    clear_scene()
    m_cream = make_mat("cream", "#f4efe4", roughness=0.65)
    m_gold = make_mat("gold", "#dfaf54", roughness=0.36, metallic=0.6)
    m_red = make_mat("carpet", "#cf4545", roughness=0.78)
    m_dark = make_mat("camera_body", "#272d38", roughness=0.42, metallic=0.25)
    m_teal = make_mat("wave_teal", "#349ec9", roughness=0.35, metallic=0.15)
    m_glow = make_mat("warm_lamp", "#ffe4a8", roughness=0.3, emission_hex="#ffd27d", emission_strength=2.2)
    m_wood = make_mat("wood", "#8d5e3d", roughness=0.72)
    m_screen = make_textured_mat("screen", tex["wallstreet"], roughness=0.3, emission_strength=0.65)

    # 2-tier rounded studio stage with gold trim
    add_cyl("stage_base", 1.25, 0.22, (0, 0, 0.11), m_cream, verts=28, bevel=0.03)
    add_cyl("stage_trim1", 1.27, 0.05, (0, 0, 0.21), m_gold, verts=28, bevel=0.01)
    add_cyl("stage_top", 0.96, 0.20, (0, 0.04, 0.31), m_cream, verts=28, bevel=0.03)
    add_cyl("stage_trim2", 0.98, 0.04, (0, 0.04, 0.40), m_gold, verts=28, bevel=0.01)

    # Red carpet front stairs (-Y is front!)
    for i in range(3):
        add_box(f"step_{i}", (0.56, 0.24, 0.10), (0, -0.92 - i * 0.16, 0.34 - i * 0.11), m_cream, bevel=0.018)
        add_box(f"carpet_{i}", (0.36, 0.25, 0.11), (0, -0.92 - i * 0.16, 0.345 - i * 0.11), m_red, bevel=0.01)
    for s in (-1, 1):
        add_box(f"rail_{s}", (0.07, 0.56, 0.26), (s * 0.32, -1.06, 0.28), m_cream, rot=(0.45, 0, 0), bevel=0.015)
        add_sphere(f"rail_finial_{s}", 0.065, (s * 0.32, -1.32, 0.24), m_gold)

    # Big Curved Director Screen Frame at back (+Y)
    add_box("screen_frame", (1.34, 0.14, 0.88), (0, 0.42, 0.94), m_dark, bevel=0.04)
    add_box("screen_trim", (1.40, 0.08, 0.94), (0, 0.45, 0.94), m_gold, bevel=0.03)
    add_uv_panel("screen_face", 1.18, 0.74, (0, 0.345, 0.94), m_screen)
    # Screen pillars
    for s in (-1, 1):
        add_cyl(f"pillar_{s}", 0.06, 0.52, (s * 0.52, 0.42, 0.54), m_gold, bevel=0.01)

    # Stylized Cinema Camera on Tripod (left-front)
    add_cyl("tripod_stem", 0.045, 0.42, (-0.42, -0.25, 0.62), m_dark, bevel=0.01)
    add_box("cam_body", (0.30, 0.38, 0.24), (-0.42, -0.22, 0.88), m_dark, rot=(0.08, 0, -0.45), bevel=0.03)
    add_cyl("cam_lens", 0.09, 0.22, (-0.31, -0.38, 0.88), m_gold, rot=(math.pi / 2, 0, -0.45), bevel=0.015)
    add_cyl("reel1", 0.11, 0.06, (-0.46, -0.15, 1.06), m_dark, rot=(0, math.pi / 2, -0.45), bevel=0.01)
    add_cyl("reel2", 0.10, 0.06, (-0.36, -0.28, 1.05), m_dark, rot=(0, math.pi / 2, -0.45), bevel=0.01)

    # Miniature Riemann Wave Pedestal & Clapperboard (right-front)
    add_cyl("pedestal", 0.22, 0.28, (0.44, -0.22, 0.55), m_wood, bevel=0.02)
    # Wave sculpture (3 curved ribs)
    for k in range(-1, 2):
        add_box(f"wave_rib_{k}", (0.34, 0.05, 0.14 + abs(k) * 0.04), (0.44, -0.22 + k * 0.09, 0.77), m_teal, rot=(0.15 * k, 0.2, 0.2), bevel=0.015)
    add_sphere("wave_orb", 0.075, (0.44, -0.22, 0.94), m_glow)

    # Studio Lanterns flanking the stage
    for s in (-1, 1):
        add_cyl(f"lamp_post_{s}", 0.035, 0.58, (s * 0.78, -0.32, 0.62), m_gold, bevel=0.008)
        add_sphere(f"lamp_bulb_{s}", 0.11, (s * 0.78, -0.32, 0.95), m_glow)
        add_cone(f"lamp_hat_{s}", 0.15, 0.05, 0.10, (s * 0.78, -0.32, 1.06), m_red, verts=12)

    glb = os.path.join(MODELS_DIR, "wallstreet-studio.glb")
    finalize_and_export(glb, target_max_dim=2.45)
    return glb


# ==============================================================================
# MODEL 3: ServicePilot (Futuristic AI Control Tower + RAG Radar Dish)
# ==============================================================================
def build_servicepilot_tower(tex):
    clear_scene()
    m_white = make_mat("pearl", "#f4f6fc", roughness=0.45)
    m_indigo = make_mat("indigo", "#5b55e6", roughness=0.42, metallic=0.1)
    m_teal = make_mat("teal", "#4ac4b8", roughness=0.4)
    m_glass = make_mat("glass", "#72b8f5", roughness=0.16, metallic=0.35)
    m_wood = make_mat("wood", "#c89968", roughness=0.72)
    m_glow = make_mat("beacon", "#7cf4ff", roughness=0.2, emission_hex="#6beeff", emission_strength=2.4)
    m_screen = make_textured_mat("sp_screen", tex["servicepilot"], roughness=0.28, emission_strength=0.45)

    # Rounded hexagonal stone deck
    add_cyl("deck", 1.16, 0.20, (0, 0, 0.10), m_white, verts=24, bevel=0.03)
    add_cyl("deck_ring", 1.18, 0.05, (0, 0, 0.19), m_indigo, verts=24, bevel=0.01)

    # Front wooden entry steps
    for i in range(2):
        add_box(f"step_{i}", (0.58, 0.22, 0.09), (0, -1.06 - i * 0.16, 0.16 - i * 0.08), m_wood, bevel=0.015)

    # Main rounded tower pavilion body
    add_cyl("tower_lower", 0.76, 0.88, (0, 0.04, 0.62), m_white, verts=24, bevel=0.05)
    # Recessed curved bay window band
    add_cyl("window_band", 0.78, 0.34, (0, 0.04, 0.72), m_glass, verts=24, bevel=0.02)
    # Indigo canopy eave
    add_cyl("eave", 0.94, 0.14, (0, 0.04, 1.10), m_indigo, verts=24, bevel=0.04)

    # Upper observation cupola
    add_cyl("cupola", 0.56, 0.46, (0, 0.04, 1.38), m_white, verts=20, bevel=0.04)
    add_cyl("cupola_glass", 0.58, 0.22, (0, 0.04, 1.40), m_glass, verts=20, bevel=0.01)
    add_sphere("roof_dome", 0.54, (0, 0.04, 1.62), m_indigo, scale=(1.0, 1.0, 0.48))

    # Rooftop RAG satellite dish & glowing AI core beacon
    add_cyl("mast", 0.045, 0.42, (0, 0.04, 1.96), m_white, bevel=0.01)
    add_sphere("beacon_orb", 0.11, (0, 0.04, 2.22), m_glow)
    add_cone("dish", 0.26, 0.04, 0.12, (0.34, -0.14, 1.84), m_teal, rot=(0.55, 0.35, 0.2), verts=16)

    # Front holographic ServicePilot dashboard awning
    add_box("door_frame", (0.52, 0.18, 0.66), (0, -0.70, 0.54), m_indigo, bevel=0.03)
    add_box("door_glass", (0.38, 0.10, 0.54), (0, -0.75, 0.50), m_glass, bevel=0.015)
    add_box("sign_frame", (0.86, 0.10, 0.52), (0, -0.82, 1.24), m_white, bevel=0.03)
    add_uv_panel("sign_face", 0.76, 0.44, (0, -0.875, 1.24), m_screen)

    # Side planter pods
    for s in (-1, 1):
        add_cyl(f"pot_{s}", 0.16, 0.18, (s * 0.88, -0.45, 0.28), m_teal, bevel=0.02)
        add_sphere(f"shrub_{s}", 0.15, (s * 0.88, -0.45, 0.44), make_mat(f"leaf_{s}", "#5bc47d", 0.8))

    glb = os.path.join(MODELS_DIR, "servicepilot-tower.glb")
    finalize_and_export(glb, target_max_dim=2.45)
    return glb


# ==============================================================================
# MODEL 4: OfferFlow (Cozy macOS Career Cottage + Display Sign + Coral Mailbox)
# ==============================================================================
def build_offerflow_post(tex):
    clear_scene()
    m_cream = make_mat("wall", "#f7f1e3", roughness=0.7)
    m_slate = make_mat("roof", "#3e5c82", roughness=0.55)
    m_wood = make_mat("oak", "#c58e5a", roughness=0.72)
    m_coral = make_mat("coral", "#eb6b5e", roughness=0.45)
    m_mint = make_mat("mint", "#5ec497", roughness=0.5)
    m_warm = make_mat("window_warm", "#ffdf99", roughness=0.25, emission_hex="#ffd170", emission_strength=1.4)
    m_metal = make_mat("alu", "#cfd6e0", roughness=0.3, metallic=0.65)
    m_screen = make_textured_mat("of_screen", tex["offerflow"], roughness=0.28, emission_strength=0.42)

    # Warm wooden veranda deck
    add_box("deck", (2.10, 1.80, 0.20), (0, 0, 0.10), m_wood, bevel=0.04)
    # Entry steps (-Y)
    add_box("step1", (0.66, 0.24, 0.10), (-0.15, -0.96, 0.08), m_wood, bevel=0.015)

    # Main cozy studio cabin
    add_box("cabin", (1.58, 1.24, 0.96), (-0.06, 0.12, 0.66), m_cream, bevel=0.05)

    # Pitched gabled slate-blue roof (two sloped slabs + ridge cap)
    add_box("roof_l", (1.12, 1.48, 0.12), (-0.50, 0.12, 1.38), m_slate, rot=(0, -0.58, 0), bevel=0.03)
    add_box("roof_r", (1.12, 1.48, 0.12), (0.38, 0.12, 1.38), m_slate, rot=(0, 0.58, 0), bevel=0.03)
    add_cyl("roof_ridge", 0.08, 1.50, (-0.06, 0.12, 1.66), m_slate, rot=(math.pi / 2, 0, 0), bevel=0.02)
    # Chimney
    add_box("chimney", (0.24, 0.24, 0.46), (0.46, 0.35, 1.62), m_coral, bevel=0.03)

    # Cozy warm-lit front door & bay window
    add_box("door", (0.40, 0.08, 0.68), (-0.36, -0.51, 0.54), m_wood, bevel=0.02)
    add_sphere("knob", 0.035, (-0.23, -0.56, 0.52), m_warm)
    add_box("win_frame", (0.52, 0.12, 0.42), (0.28, -0.51, 0.68), m_wood, bevel=0.02)
    add_box("win_glow", (0.42, 0.08, 0.32), (0.28, -0.54, 0.68), m_warm, bevel=0.01)

    # Iconic macOS Monitor Billboard on right-front porch
    add_box("mon_stand", (0.14, 0.12, 0.28), (0.64, -0.52, 0.34), m_metal, bevel=0.02)
    add_box("mon_base", (0.36, 0.24, 0.04), (0.64, -0.52, 0.21), m_metal, bevel=0.01)
    add_box("mon_body", (0.78, 0.08, 0.52), (0.64, -0.52, 0.68), m_metal, rot=(0, 0, -0.22), bevel=0.025)
    add_uv_panel("mon_screen", 0.70, 0.44, (0.628, -0.568, 0.68), m_screen, rot=(0, 0, -0.22))

    # Bright Coral Career Mailbox on left-front porch
    add_cyl("mail_post", 0.04, 0.46, (-0.82, -0.56, 0.42), m_wood, bevel=0.01)
    add_box("mail_box", (0.20, 0.32, 0.20), (-0.82, -0.56, 0.68), m_coral, bevel=0.04)
    add_box("mail_flag", (0.04, 0.04, 0.18), (-0.70, -0.54, 0.78), m_mint, bevel=0.008)

    # Warm porch lantern
    add_sphere("porch_lamp", 0.085, (-0.36, -0.60, 0.98), m_warm)

    glb = os.path.join(MODELS_DIR, "offerflow-post.glb")
    finalize_and_export(glb, target_max_dim=2.40)
    return glb


# ==============================================================================
# MODEL 5: FORGE (Sunlit Timber & Steel Training Pavilion + Squat Rack + Readiness Board)
# ==============================================================================
def build_forge_gym(tex):
    clear_scene()
    m_timber = make_mat("timber", "#b87e4b", roughness=0.72)
    m_steel = make_mat("steel", "#2e3440", roughness=0.38, metallic=0.45)
    m_orange = make_mat("forge_orange", "#ff7446", roughness=0.42)
    m_sage = make_mat("forge_sage", "#67c996", roughness=0.55)
    m_mat_blue = make_mat("yoga_mat", "#56a6e8", roughness=0.75)
    m_stone = make_mat("deck_stone", "#e5dfd3", roughness=0.78)
    m_glow = make_mat("spot", "#fff0c4", roughness=0.25, emission_hex="#ffe194", emission_strength=1.8)
    m_screen = make_textured_mat("fg_screen", tex["forge"], roughness=0.28, emission_strength=0.55)

    # Stepped sunlit stone & wood training platform
    add_box("base_stone", (2.15, 1.85, 0.18), (0, 0, 0.09), m_stone, bevel=0.04)
    add_box("wood_floor", (1.88, 1.56, 0.08), (0, 0.04, 0.21), m_timber, bevel=0.025)
    add_box("entry_step", (0.72, 0.24, 0.09), (0, -0.96, 0.07), m_stone, bevel=0.015)

    # 4 Steel Corner Posts + Slatted Timber Pergola Roof
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(f"post_{sx}_{sy}", (0.11, 0.11, 1.24), (sx * 0.84, sy * 0.68 + 0.04, 0.84), m_steel, bevel=0.02)
    # Roof outer beams
    add_box("beam_f", (1.92, 0.13, 0.13), (0, -0.64, 1.46), m_steel, bevel=0.02)
    add_box("beam_b", (1.92, 0.13, 0.13), (0, 0.72, 1.46), m_steel, bevel=0.02)
    # Slatted timber pergola louvers
    for i in range(6):
        add_box(f"slat_{i}", (0.12, 1.54, 0.09), (-0.75 + i * 0.30, 0.04, 1.52), m_timber, bevel=0.018)

    # Back FORGE Readiness Board
    add_box("board_frame", (1.24, 0.10, 0.74), (0, 0.62, 0.88), m_steel, bevel=0.03)
    add_uv_panel("board_face", 1.12, 0.64, (0, 0.565, 0.88), m_screen)

    # Miniature Squat Rack + Orange-Plate Barbell (left)
    for sx in (-0.54, -0.14):
        add_box(f"rack_{sx}", (0.06, 0.06, 0.78), (sx, -0.05, 0.64), m_steel, bevel=0.01)
    add_cyl("barbell", 0.022, 0.86, (-0.34, -0.08, 0.78), m_steel, rot=(0, math.pi / 2, 0), bevel=0.004)
    for sx in (-0.70, -0.64, -0.04, 0.02):
        add_cyl(f"plate_{sx}", 0.13, 0.036, (sx, -0.08, 0.78), m_orange, rot=(0, math.pi / 2, 0), bevel=0.008)

    # Yoga Mat & Kettlebells (right)
    add_box("mat", (0.50, 0.92, 0.03), (0.44, -0.04, 0.27), m_mat_blue, bevel=0.008)
    add_sphere("kb1", 0.10, (0.52, -0.35, 0.36), m_orange)
    add_sphere("kb2", 0.085, (0.34, -0.38, 0.34), m_sage)

    # Overhead warm pergola lights
    for sx in (-0.42, 0.42):
        add_sphere(f"light_{sx}", 0.075, (sx, -0.58, 1.38), m_glow)

    glb = os.path.join(MODELS_DIR, "forge-gym.glb")
    finalize_and_export(glb, target_max_dim=2.40)
    return glb


# ==============================================================================
# MODEL 6: Portfolio Atelier (Wang Ruifeng's Garden Studio Pavilion)
# ==============================================================================
def build_portfolio_atelier():
    clear_scene()
    m_stone = make_mat("stone", "#f0eadc", roughness=0.72)
    m_wood = make_mat("cedar", "#b57445", roughness=0.68)
    m_sage = make_mat("sage_roof", "#6ba670", roughness=0.52)
    m_gold = make_mat("brass", "#dfa84d", roughness=0.35, metallic=0.6)
    m_warm = make_mat("interior_glow", "#ffe09a", roughness=0.25, emission_hex="#ffce6e", emission_strength=1.55)
    m_leaf = make_mat("leaf", "#55b86e", roughness=0.78)
    m_pink = make_mat("blossom", "#f29ec0", roughness=0.7)

    # Circular stone terrace
    add_cyl("terrace", 1.20, 0.20, (0, 0, 0.10), m_stone, verts=24, bevel=0.03)
    add_box("steps", (0.64, 0.32, 0.12), (0, -1.08, 0.08), m_stone, bevel=0.02)

    # Octagonal timber & glowing glass studio walls
    add_cyl("walls_base", 0.84, 0.26, (0, 0, 0.32), m_wood, verts=8, bevel=0.02)
    add_cyl("walls_glass", 0.80, 0.64, (0, 0, 0.72), m_warm, verts=8, bevel=0.01)

    # 8 Wooden corner columns
    for i in range(8):
        a = (i / 8) * math.pi * 2 + math.pi / 8
        add_cyl(f"col_{i}", 0.055, 0.94, (math.cos(a) * 0.82, math.sin(a) * 0.82, 0.66), m_wood, bevel=0.01)

    # Double-tier upturned sage-green garden pavilion roof
    add_cone("roof1", 1.24, 0.56, 0.42, (0, 0, 1.32), m_sage, verts=8)
    add_cyl("roof_neck", 0.52, 0.20, (0, 0, 1.56), m_wood, verts=8, bevel=0.02)
    add_cone("roof2", 0.76, 0.08, 0.40, (0, 0, 1.84), m_sage, verts=8)
    add_sphere("finial", 0.095, (0, 0, 2.08), m_gold)

    # Front lantern pair + garden potted tree
    for s in (-1, 1):
        add_sphere(f"lantern_{s}", 0.09, (s * 0.46, -0.82, 1.02), m_warm)
        add_cyl(f"pot_{s}", 0.14, 0.16, (s * 0.76, -0.68, 0.28), m_wood, bevel=0.02)
        add_sphere(f"foliage_{s}", 0.15, (s * 0.76, -0.68, 0.45), m_leaf if s < 0 else m_pink)

    # Mini easel with canvas on front-left terrace
    add_box("easel_board", (0.34, 0.05, 0.28), (-0.54, -0.80, 0.48), m_stone, rot=(-0.2, 0, 0.35), bevel=0.01)

    glb = os.path.join(MODELS_DIR, "portfolio-atelier.glb")
    finalize_and_export(glb, target_max_dim=2.45)
    return glb


# ==============================================================================
# MODEL 7: Huang NVIDIA 4K Showcase (Emerald GPU Silicon Obelisk + Screening Dais)
# ==============================================================================
def build_huang_cinema(tex):
    clear_scene()
    m_slate = make_mat("dark_slate", "#272d38", roughness=0.48, metallic=0.25)
    m_gold = make_mat("gold", "#e0b354", roughness=0.32, metallic=0.7)
    m_emerald = make_mat("emerald", "#76e062", roughness=0.22, emission_hex="#68e858", emission_strength=1.4)
    m_cream = make_mat("stone", "#ebe6da", roughness=0.68)
    m_glow = make_mat("bulb", "#ffe9ad", roughness=0.2, emission_hex="#ffd97a", emission_strength=2.2)
    m_silicon = make_textured_mat("silicon", tex["silicon"], roughness=0.32, emission_strength=0.55)

    # Stepped octagonal tech dais
    add_cyl("dais1", 1.16, 0.18, (0, 0, 0.09), m_cream, verts=8, bevel=0.03)
    add_cyl("dais2", 0.90, 0.16, (0, 0, 0.25), m_slate, verts=8, bevel=0.03)
    add_box("front_steps", (0.54, 0.30, 0.14), (0, -0.98, 0.10), m_cream, bevel=0.018)

    # GPU Chip Monument Chassis + Gold Heatsink Fins
    add_box("gpu_base", (1.02, 0.62, 0.22), (0, 0.05, 0.44), m_slate, bevel=0.04)
    add_box("gpu_tower", (0.86, 0.34, 1.18), (0, 0.12, 1.12), m_slate, bevel=0.05)
    add_uv_panel("silicon_front", 0.68, 0.96, (0, -0.055, 1.14), m_silicon)

    # Gold heatsink fins on both sides
    for s in (-1, 1):
        for k in range(5):
            add_box(f"fin_{s}_{k}", (0.14, 0.28, 0.06), (s * 0.48, 0.12, 0.72 + k * 0.20), m_gold, bevel=0.01)

    # Floating glowing emerald silicon crystal crown on top
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.22, location=(0, 0.12, 1.98))
    crys = bpy.context.active_object
    crys.scale = (0.85, 0.85, 1.35)
    bpy.ops.object.transform_apply(scale=True)
    crys.data.materials.append(m_emerald)

    # Gold orbit ring around crystal
    bpy.ops.mesh.primitive_torus_add(major_radius=0.34, minor_radius=0.03, location=(0, 0.12, 1.96), rotation=(0.45, 0.25, 0))
    ring = bpy.context.active_object
    ring.data.materials.append(m_gold)
    set_smooth(ring)

    # Warm marquee lamps in front
    for s in (-1, 1):
        add_cyl(f"post_{s}", 0.04, 0.42, (s * 0.68, -0.45, 0.46), m_gold, bevel=0.008)
        add_sphere(f"bulb_{s}", 0.095, (s * 0.68, -0.45, 0.72), m_glow)

    glb = os.path.join(MODELS_DIR, "huang-cinema.glb")
    finalize_and_export(glb, target_max_dim=2.45)
    return glb


def main():
    tex = generate_textures()
    built = [
        ("avatar-head", build_avatar_head()),
        ("wallstreet-studio", build_wallstreet_studio(tex)),
        ("servicepilot-tower", build_servicepilot_tower(tex)),
        ("offerflow-post", build_offerflow_post(tex)),
        ("forge-gym", build_forge_gym(tex)),
        ("portfolio-atelier", build_portfolio_atelier()),
        ("huang-cinema", build_huang_cinema(tex)),
    ]
    for name, glb_path in built:
        render_turnaround_sheet(name, glb_path)
    print("ALL_MODELS_AND_TURNAROUNDS_DONE")


if __name__ == "__main__":
    main()
