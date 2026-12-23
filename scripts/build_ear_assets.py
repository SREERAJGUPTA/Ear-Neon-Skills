"""
Headless Blender 5.3 pipeline for Auris Atelier:
  - Pure bmesh + bpy.data procedural sculpting (no UI-dependent bpy.ops).
  - Exports public/models/ossicles_rig.glb and public/models/cochlea_cutaway.glb
  - Renders 4K (3840x2160) transparent RGBA studio plates into work/renders/

Usage:
  blender --background --python scripts/build_ear_assets.py
"""

from __future__ import annotations

import math
import os
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "public" / "models"
RENDERS_DIR = ROOT / "work" / "renders"

# Exact palette sampled from assets/source/ear-cutaway.png
PALETTE = {
    "ivory_bg": "#FDF0E1",
    "tympanic": "#D4BEA8",
    "tympanic_rim": "#C59E86",
    "malleus": "#EDD1A6",
    "incus": "#E3C292",
    "stapes": "#EAD0A2",
    "oval_rim": "#C9B496",
    "oval_membrane": "#8EAFA4",
    "vestibule": "#87B6AA",
    "canals": "#9CC6BB",
    "cochlea_shell": "#7EADA0",
    "cochlea_core": "#62866F",
    "nerve": "#E2B450",
    "nerve_light": "#F0CA6C",
    "bm_apex": "#569F95",   # Low frequency (~20 Hz)
    "bm_mid": "#DFDAA8",    # Mid frequency (~1-4 kHz)
    "bm_base": "#DF9B57",   # High frequency (~20 kHz)
}


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgb(hx: str) -> tuple[float, float, float]:
    h = hx.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def hex_to_linear_rgba(hx: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    r, g, b = hex_to_linear_rgb(hx)
    return (r, g, b, alpha)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_vec(a: Vector, b: Vector, t: float) -> Vector:
    return a * (1.0 - t) + b * t


def lerp_color3(c1: tuple[float, float, float], c2: tuple[float, float, float], t: float) -> tuple[float, float, float]:
    return (lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t))


# ---------------------------------------------------------------------------
# Pure bpy.data scene & material utilities
# ---------------------------------------------------------------------------

def clear_scene() -> None:
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh, do_unlink=True)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat, do_unlink=True)
    for cam in list(bpy.data.cameras):
        bpy.data.cameras.remove(cam, do_unlink=True)
    for light in list(bpy.data.lights):
        bpy.data.lights.remove(light, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col, do_unlink=True)


def make_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def make_material(
    name: str,
    hex_color: str,
    roughness: float = 0.35,
    metallic: float = 0.0,
    alpha: float = 1.0,
    coat_weight: float = 0.2,
    coat_roughness: float = 0.22,
    transmission: float = 0.0,
    subsurface: float = 0.0,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
    use_vertex_color: bool = False,
    double_sided: bool = False,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    lin_rgba = hex_to_linear_rgba(hex_color, 1.0)
    bsdf.inputs["Base Color"].default_value = lin_rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Alpha"].default_value = alpha
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if "Transmission Weight" in bsdf.inputs and transmission > 0.0:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    if "Subsurface Weight" in bsdf.inputs and subsurface > 0.0:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface
        if "Subsurface Scale" in bsdf.inputs:
            bsdf.inputs["Subsurface Scale"].default_value = 0.06
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.55

    if use_vertex_color:
        vc_node = nt.nodes.new("ShaderNodeVertexColor")
        vc_node.layer_name = "Color"
        nt.links.new(vc_node.outputs["Color"], bsdf.inputs["Base Color"])
        if emission_strength > 0.0 and "Emission Color" in bsdf.inputs:
            nt.links.new(vc_node.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    elif emission_hex is not None and emission_strength > 0.0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_to_linear_rgba(emission_hex, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    if alpha < 0.999 and hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    mat.use_backface_culling = not double_sided
    return mat


def finalize_mesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    collection: bpy.types.Collection,
    material: bpy.types.Material,
    pivot: Vector = Vector((0.0, 0.0, 0.0)),
    recalc_normals: bool = True,
) -> bpy.types.Object:
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    if len(mesh.color_attributes) > 0:
        mesh.color_attributes.active_color_index = 0
        mesh.color_attributes.render_color_index = 0
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = pivot.copy()
    obj.data.materials.append(material)
    collection.objects.link(obj)
    return obj


# ---------------------------------------------------------------------------
# Spline & parallel-transport (Bishop frame) sweeping helpers
# ---------------------------------------------------------------------------

def catmull_rom_chain(pts: list[Vector], samples_per_seg: int = 8) -> list[Vector]:
    if len(pts) < 2:
        return list(pts)
    ext = [pts[0] + (pts[0] - pts[1])] + list(pts) + [pts[-1] + (pts[-1] - pts[-2])]
    out: list[Vector] = []
    n_seg = len(pts) - 1
    for i in range(n_seg):
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        count = samples_per_seg if i < n_seg - 1 else samples_per_seg + 1
        for s in range(count):
            t = s / samples_per_seg
            t2 = t * t
            t3 = t2 * t
            pos = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(pos)
    return out


def compute_bishop_frames(points: list[Vector], init_normal: Vector | None = None) -> list[tuple[Vector, Vector, Vector]]:
    n = len(points)
    tangents: list[Vector] = []
    for i in range(n):
        if i == 0:
            t = points[1] - points[0]
        elif i == n - 1:
            t = points[-1] - points[-2]
        else:
            t = points[i + 1] - points[i - 1]
        if t.length < 1e-8:
            t = Vector((1.0, 0.0, 0.0))
        tangents.append(t.normalized())

    if init_normal is not None:
        normal = init_normal - tangents[0] * init_normal.dot(tangents[0])
        if normal.length < 1e-5:
            normal = Vector((0.0, 1.0, 0.0)) - tangents[0] * tangents[0].y
    else:
        ref = Vector((0.0, -1.0, 0.0)) if abs(tangents[0].y) < 0.85 else Vector((0.0, 0.0, 1.0))
        normal = ref - tangents[0] * ref.dot(tangents[0])
    normal.normalize()
    binormal = tangents[0].cross(normal).normalized()

    frames = [(tangents[0], normal, binormal)]
    for i in range(1, n):
        t_prev = tangents[i - 1]
        t_cur = tangents[i]
        axis = t_prev.cross(t_cur)
        if axis.length > 1e-6:
            angle = math.acos(max(-1.0, min(1.0, t_prev.dot(t_cur))))
            rot = Matrix.Rotation(angle, 3, axis.normalized())
            normal = (rot @ normal).normalized()
            normal = (normal - t_cur * normal.dot(t_cur)).normalized()
        binormal = t_cur.cross(normal).normalized()
        frames.append((t_cur, normal, binormal))
    return frames


def sample_profile_value(values: list[tuple[float, float]] | list[float], t: float) -> tuple[float, float]:
    """Interpolates scalar or (rx, ry) pairs along normalized t in [0, 1]."""
    m = len(values)
    pos = max(0.0, min(1.0, t)) * (m - 1)
    idx = min(int(pos), m - 2) if m > 1 else 0
    frac = pos - idx
    a = values[idx]
    b = values[min(idx + 1, m - 1)]
    if isinstance(a, tuple) and isinstance(b, tuple):
        return (lerp(a[0], b[0], frac), lerp(a[1], b[1], frac))
    return (lerp(float(a), float(b), frac), lerp(float(a), float(b), frac))


def sweep_tube(
    bm: bmesh.types.BMesh,
    points: list[Vector],
    radii: list[float] | list[tuple[float, float]],
    radial_segs: int = 16,
    cap_start: bool = True,
    cap_end: bool = True,
    mat_index: int = 0,
    uv_layer=None,
    init_normal: Vector | None = None,
    bulge_fn=None,
) -> list[list[bmesh.types.BMVert]]:
    frames = compute_bishop_frames(points, init_normal=init_normal)
    rings: list[list[bmesh.types.BMVert]] = []
    n_pts = len(points)

    for i, p in enumerate(points):
        t_u = i / max(1, n_pts - 1)
        rn, rb = sample_profile_value(radii, t_u)
        _, nrm, bnr = frames[i]
        ring: list[bmesh.types.BMVert] = []
        for j in range(radial_segs):
            ang = 2.0 * math.pi * j / radial_segs
            scale = bulge_fn(t_u, ang) if bulge_fn is not None else 1.0
            offset = (nrm * (math.cos(ang) * rn) + bnr * (math.sin(ang) * rb)) * scale
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(n_pts - 1):
        u0 = i / max(1, n_pts - 1)
        u1 = (i + 1) / max(1, n_pts - 1)
        for j in range(radial_segs):
            jn = (j + 1) % radial_segs
            v0 = j / radial_segs
            v1 = (j + 1) / radial_segs
            f = bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][jn], rings[i][jn]))
            f.material_index = mat_index
            if uv_layer is not None:
                uvs = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv

    if cap_start and len(rings[0]) >= 3:
        c0 = bm.verts.new(points[0] - frames[0][0] * (sample_profile_value(radii, 0.0)[0] * 0.25))
        for j in range(radial_segs):
            jn = (j + 1) % radial_segs
            f = bm.faces.new((c0, rings[0][jn], rings[0][j]))
            f.material_index = mat_index
            if uv_layer is not None:
                for loop in f.loops:
                    loop[uv_layer].uv = (0.0, 0.5)

    if cap_end and len(rings[-1]) >= 3:
        c1 = bm.verts.new(points[-1] + frames[-1][0] * (sample_profile_value(radii, 1.0)[0] * 0.25))
        for j in range(radial_segs):
            jn = (j + 1) % radial_segs
            f = bm.faces.new((c1, rings[-1][j], rings[-1][jn]))
            f.material_index = mat_index
            if uv_layer is not None:
                for loop in f.loops:
                    loop[uv_layer].uv = (1.0, 0.5)

    return rings


def add_ellipsoid(
    bm: bmesh.types.BMesh,
    center: Vector,
    radii: Vector,
    u_segs: int = 16,
    v_segs: int = 10,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    mat_index: int = 0,
    deform_fn=None,
) -> None:
    rot_m = Euler(rot_euler, "XYZ").to_matrix()
    rings: list[list[bmesh.types.BMVert]] = []
    south = bm.verts.new(center + rot_m @ Vector((0.0, 0.0, -radii.z)))
    north = bm.verts.new(center + rot_m @ Vector((0.0, 0.0, radii.z)))

    for iv in range(1, v_segs):
        phi = -0.5 * math.pi + math.pi * iv / v_segs
        cp, sp = math.cos(phi), math.sin(phi)
        ring: list[bmesh.types.BMVert] = []
        for iu in range(u_segs):
            theta = 2.0 * math.pi * iu / u_segs
            local = Vector((cp * math.cos(theta) * radii.x, cp * math.sin(theta) * radii.y, sp * radii.z))
            if deform_fn is not None:
                local = deform_fn(local, theta, phi)
            ring.append(bm.verts.new(center + rot_m @ local))
        rings.append(ring)

    for iu in range(u_segs):
        iun = (iu + 1) % u_segs
        f1 = bm.faces.new((south, rings[0][iun], rings[0][iu]))
        f1.material_index = mat_index
        f2 = bm.faces.new((north, rings[-1][iu], rings[-1][iun]))
        f2.material_index = mat_index

    for iv in range(len(rings) - 1):
        for iu in range(u_segs):
            iun = (iu + 1) % u_segs
            f = bm.faces.new((rings[iv][iu], rings[iv][iun], rings[iv + 1][iun], rings[iv + 1][iu]))
            f.material_index = mat_index


def add_torus_ring(
    bm: bmesh.types.BMesh,
    center: Vector,
    major_rx: float,
    major_ry: float,
    minor_r: float,
    major_segs: int = 40,
    minor_segs: int = 12,
    plane_normal: Vector = Vector((1.0, 0.0, 0.0)),
    mat_index: int = 0,
    uv_layer=None,
) -> None:
    n = plane_normal.normalized()
    up = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((0.0, 1.0, 0.0))
    u_axis = up.cross(n).normalized()
    v_axis = n.cross(u_axis).normalized()

    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(major_segs):
        theta = 2.0 * math.pi * i / major_segs
        radial_dir = u_axis * math.cos(theta) + v_axis * math.sin(theta)
        core = center + u_axis * (math.cos(theta) * major_rx) + v_axis * (math.sin(theta) * major_ry)
        rdir = radial_dir.normalized()
        ring: list[bmesh.types.BMVert] = []
        for j in range(minor_segs):
            phi = 2.0 * math.pi * j / minor_segs
            pos = core + (rdir * math.cos(phi) + n * math.sin(phi)) * minor_r
            ring.append(bm.verts.new(pos))
        rings.append(ring)

    for i in range(major_segs):
        inxt = (i + 1) % major_segs
        for j in range(minor_segs):
            jn = (j + 1) % minor_segs
            f = bm.faces.new((rings[i][j], rings[inxt][j], rings[inxt][jn], rings[i][jn]))
            f.material_index = mat_index
            if uv_layer is not None:
                uvs = (
                    (i / major_segs, j / minor_segs),
                    ((i + 1) / major_segs, j / minor_segs),
                    ((i + 1) / major_segs, (j + 1) / minor_segs),
                    (i / major_segs, (j + 1) / minor_segs),
                )
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv


# ---------------------------------------------------------------------------
# MODEL 1: Ossicles Rig (Tympanic Membrane + Malleus + Incus + Stapes + Oval Window)
# ---------------------------------------------------------------------------

def build_ossicles_rig() -> bpy.types.Collection:
    col = make_collection("OssiclesRig")

    mat_tm = make_material(
        "Mat_TympanicMembrane", PALETTE["tympanic"],
        roughness=0.26, alpha=0.78, coat_weight=0.38, subsurface=0.18, double_sided=True,
    )
    mat_tm_rim = make_material(
        "Mat_TympanicAnnulus", PALETTE["tympanic_rim"],
        roughness=0.42, coat_weight=0.22, subsurface=0.10,
    )
    mat_malleus = make_material(
        "Mat_Malleus", PALETTE["malleus"],
        roughness=0.34, coat_weight=0.22, subsurface=0.12,
    )
    mat_incus = make_material(
        "Mat_Incus", PALETTE["incus"],
        roughness=0.36, coat_weight=0.20, subsurface=0.12,
    )
    mat_stapes = make_material(
        "Mat_Stapes", PALETTE["stapes"],
        roughness=0.32, coat_weight=0.24, subsurface=0.10,
    )
    mat_oval_rim = make_material(
        "Mat_OvalWindowRim", PALETTE["oval_rim"],
        roughness=0.46, coat_weight=0.15,
    )
    mat_oval_mem = make_material(
        "Mat_OvalWindowMembrane", PALETTE["oval_membrane"],
        roughness=0.28, alpha=0.84, coat_weight=0.35, double_sided=True,
    )

    # 1. Tympanic Membrane (oblique conical pars tensa + fibrocartilaginous annulus)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    tilt = Matrix.Rotation(math.radians(20.0), 3, "Y")
    rad_segs = 48
    ring_segs = 14
    ry_max, rz_max = 0.88, 1.02
    cone_depth = 0.25

    center_front = bm.verts.new(tilt @ Vector((cone_depth, 0.0, 0.0)))
    rings: list[list[bmesh.types.BMVert]] = []
    for ir in range(1, ring_segs + 1):
        rr = ir / ring_segs
        # Slightly curved catenary cone profile matching Helmholtz description
        catenary_x = cone_depth * ((1.0 - rr) ** 1.35) - 0.025 * math.sin(math.pi * rr)
        ring: list[bmesh.types.BMVert] = []
        for ia in range(rad_segs):
            ang = 2.0 * math.pi * ia / rad_segs
            ripple = 0.008 * math.sin(ang * 16.0) * math.sin(math.pi * rr)
            # Subtle superior notch (pars flaccida flattening)
            flaccida = 0.96 if math.sin(ang) > 0.7 else 1.0
            local_p = Vector((catenary_x + ripple, math.cos(ang) * ry_max * rr, math.sin(ang) * rz_max * rr * flaccida))
            ring.append(bm.verts.new(tilt @ local_p))
        rings.append(ring)

    # Center fan
    for ia in range(rad_segs):
        ian = (ia + 1) % rad_segs
        f = bm.faces.new((center_front, rings[0][ia], rings[0][ian]))
        f.material_index = 0
        for loop, uv_c in zip(f.loops, ((0.5, 0.0), (ia / rad_segs, 1.0 / ring_segs), ((ia + 1) / rad_segs, 1.0 / ring_segs))):
            loop[uv].uv = uv_c

    for ir in range(len(rings) - 1):
        v0 = (ir + 1) / ring_segs
        v1 = (ir + 2) / ring_segs
        for ia in range(rad_segs):
            ian = (ia + 1) % rad_segs
            u0 = ia / rad_segs
            u1 = (ia + 1) / rad_segs
            f = bm.faces.new((rings[ir][ia], rings[ir + 1][ia], rings[ir + 1][ian], rings[ir][ian]))
            f.material_index = 0
            for loop, uv_c in zip(f.loops, ((u0, v0), (u0, v1), (u1, v1), (u1, v0))):
                loop[uv].uv = uv_c

    # Thickened outer annulus rim
    add_torus_ring(
        bm, Vector((0.0, 0.0, 0.0)), ry_max * 0.985, rz_max * 0.965, 0.068,
        major_segs=48, minor_segs=10,
        plane_normal=tilt @ Vector((1.0, 0.0, 0.0)),
        mat_index=1, uv_layer=uv,
    )
    tm_obj = finalize_mesh_object("TympanicMembrane", bm, col, mat_tm, Vector((0.0, 0.0, 0.0)))
    tm_obj.data.materials.append(mat_tm_rim)

    # 2. Malleus — Pivot at neck/anterior ligament (0.44, 0.0, 0.56)
    m_pivot = Vector((0.44, 0.0, 0.56))
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    # Main shaft: Head (top) -> Neck (0,0,0) -> Manubrium handle curved onto umbo
    malleus_ctrl = [
        Vector((0.04, 0.02, 0.42)),   # top of head
        Vector((0.02, 0.01, 0.24)),   # head mid
        Vector((0.00, 0.00, 0.00)),   # neck / pivot
        Vector((-0.09, -0.02, -0.22)), # upper manubrium
        Vector((-0.20, -0.01, -0.44)), # mid manubrium
        Vector((-0.26, 0.00, -0.60)),  # spatula tip at TM umbo (~0.18, 0, -0.04)
    ]
    malleus_pts = catmull_rom_chain(malleus_ctrl, samples_per_seg=8)
    malleus_radii = [
        (0.16, 0.14),
        (0.21, 0.18),  # bulbous head
        (0.15, 0.13),
        (0.088, 0.082), # slender neck
        (0.072, 0.068),
        (0.056, 0.062),
        (0.050, 0.056),
        (0.060, 0.038), # flattened spatula tip touching eardrum
    ]
    sweep_tube(bm, malleus_pts, malleus_radii, radial_segs=20, uv_layer=uv, init_normal=Vector((0.0, -1.0, 0.0)))

    # Sculpted bulbous head saddle detail
    add_ellipsoid(
        bm, Vector((0.05, 0.01, 0.30)), Vector((0.20, 0.17, 0.21)),
        u_segs=22, v_segs=14, rot_euler=(0.08, 0.18, 0.0),
    )

    # Lateral process (short projection touching upper tympanic margin)
    lat_pts = catmull_rom_chain([
        Vector((-0.03, -0.02, -0.05)),
        Vector((-0.14, -0.08, -0.03)),
        Vector((-0.22, -0.10, -0.01)),
    ], samples_per_seg=5)
    sweep_tube(bm, lat_pts, [0.065, 0.052, 0.032], radial_segs=12, uv_layer=uv)

    # Anterior process
    ant_pts = catmull_rom_chain([
        Vector((-0.01, -0.03, 0.04)),
        Vector((0.05, -0.14, 0.08)),
        Vector((0.08, -0.22, 0.10)),
    ], samples_per_seg=4)
    sweep_tube(bm, ant_pts, [0.050, 0.036, 0.020], radial_segs=10, uv_layer=uv)

    finalize_mesh_object("Malleus", bm, col, mat_malleus, m_pivot)

    # 3. Incus — Pivot at body/posterior ligament (0.84, 0.0, 0.48)
    i_pivot = Vector((0.84, 0.0, 0.48))
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    # Body articulating with Malleus head
    add_ellipsoid(
        bm, Vector((-0.12, 0.02, 0.28)), Vector((0.22, 0.16, 0.20)),
        u_segs=22, v_segs=14, rot_euler=(0.05, -0.25, 0.0),
    )

    # Short process (crus breve) extending posteriorly-medially
    short_pts = catmull_rom_chain([
        Vector((-0.04, 0.02, 0.24)),
        Vector((0.18, 0.04, 0.19)),
        Vector((0.36, 0.06, 0.15)),
    ], samples_per_seg=6)
    sweep_tube(bm, short_pts, [0.11, 0.078, 0.044], radial_segs=14, uv_layer=uv)

    # Long process (crus longum) descending and curving into lenticular knob at world ~(1.36, 0, -0.05)
    long_pts = catmull_rom_chain([
        Vector((-0.05, 0.00, 0.18)),
        Vector((0.12, -0.02, 0.02)),
        Vector((0.28, -0.03, -0.22)),
        Vector((0.40, -0.01, -0.44)),
        Vector((0.52, 0.00, -0.53)),
    ], samples_per_seg=8)
    long_radii = [
        (0.115, 0.095),
        (0.085, 0.076),
        (0.068, 0.062),
        (0.056, 0.052),
        (0.048, 0.046),
        (0.062, 0.058),  # lenticular neck/knob flare
    ]
    sweep_tube(bm, long_pts, long_radii, radial_segs=16, uv_layer=uv)

    # Rounded lenticular process
    add_ellipsoid(
        bm, Vector((0.55, 0.00, -0.53)), Vector((0.068, 0.064, 0.064)),
        u_segs=16, v_segs=10,
    )

    finalize_mesh_object("Incus", bm, col, mat_incus, i_pivot)

    # 4. Stapes — Pivot at incudostapedial joint (1.37, 0.0, -0.05) for seamless articulation
    s_pivot = Vector((1.37, 0.0, -0.05))
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    # Cupped head & short neck
    neck_pts = catmull_rom_chain([
        Vector((0.00, 0.00, 0.00)),
        Vector((0.10, 0.00, -0.01)),
        Vector((0.19, 0.00, -0.02)),
    ], samples_per_seg=5)
    sweep_tube(bm, neck_pts, [0.066, 0.052, 0.062], radial_segs=14, uv_layer=uv)

    # Anterior crus (graceful lower/front arch leaving hollow obturator opening)
    ant_crus = catmull_rom_chain([
        Vector((0.17, -0.02, -0.02)),
        Vector((0.32, -0.11, -0.14)),
        Vector((0.49, -0.12, -0.18)),
        Vector((0.61, -0.08, -0.16)),
    ], samples_per_seg=7)
    sweep_tube(bm, ant_crus, [0.042, 0.036, 0.035, 0.042], radial_segs=12, uv_layer=uv)

    # Posterior crus (slightly thicker arched upper/rear limb)
    post_crus = catmull_rom_chain([
        Vector((0.17, 0.02, -0.01)),
        Vector((0.33, 0.11, 0.10)),
        Vector((0.50, 0.12, 0.12)),
        Vector((0.62, 0.08, 0.07)),
    ], samples_per_seg=7)
    sweep_tube(bm, post_crus, [0.045, 0.039, 0.038, 0.046], radial_segs=12, uv_layer=uv)

    # Oval contoured footplate (basis stapedis) flush near world X = 2.02
    add_ellipsoid(
        bm, Vector((0.62, 0.0, -0.045)), Vector((0.046, 0.15, 0.22)),
        u_segs=24, v_segs=12, rot_euler=(0.0, 0.05, 0.0),
    )

    finalize_mesh_object("Stapes", bm, col, mat_stapes, s_pivot)

    # 5. Oval Window — Pivot (2.05, 0.0, -0.10)
    ow_pivot = Vector((2.05, 0.0, -0.10))
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    # Flexible inner annular membrane
    add_ellipsoid(
        bm, Vector((0.0, 0.0, 0.0)), Vector((0.028, 0.17, 0.245)),
        u_segs=28, v_segs=10, mat_index=1,
    )
    # Bony oval window collar
    add_torus_ring(
        bm, Vector((0.0, 0.0, 0.0)), 0.178, 0.255, 0.050,
        major_segs=36, minor_segs=12,
        plane_normal=Vector((1.0, 0.0, 0.0)),
        mat_index=0, uv_layer=uv,
    )
    ow_obj = finalize_mesh_object("OvalWindow", bm, col, mat_oval_rim, ow_pivot)
    ow_obj.data.materials.append(mat_oval_mem)

    return col


# ---------------------------------------------------------------------------
# MODEL 2: Cochlea Cutaway (Vestibule + 3 Semicircular Canals + Cutaway Shell + Basilar Membrane + Nerve)
# ---------------------------------------------------------------------------

def build_cochlea_cutaway() -> bpy.types.Collection:
    col = make_collection("CochleaCutaway")

    mat_vest = make_material(
        "Mat_Vestibule", PALETTE["vestibule"],
        roughness=0.22, alpha=1.0, coat_weight=0.46, subsurface=0.18,
    )
    mat_canals = make_material(
        "Mat_SemicircularCanals", PALETTE["canals"],
        roughness=0.20, alpha=1.0, coat_weight=0.48, subsurface=0.16,
    )
    mat_shell = make_material(
        "Mat_CochleaShell", PALETTE["cochlea_shell"],
        roughness=0.22, alpha=0.64, coat_weight=0.50, subsurface=0.18, double_sided=True,
    )
    mat_shell_rim = make_material(
        "Mat_CochleaShellRim", PALETTE["cochlea_core"],
        roughness=0.30, alpha=1.0, coat_weight=0.38, double_sided=True,
    )
    mat_bm = make_material(
        "Mat_BasilarMembrane", PALETTE["bm_mid"],
        roughness=0.32, alpha=1.0, coat_weight=0.26,
        emission_strength=0.14, use_vertex_color=True, double_sided=True,
    )
    mat_nerve = make_material(
        "Mat_AuditoryNerve", PALETTE["nerve"],
        roughness=0.34, coat_weight=0.24, subsurface=0.16,
    )
    mat_nerve_light = make_material(
        "Mat_AuditoryNerveHighlight", PALETTE["nerve_light"],
        roughness=0.30, coat_weight=0.28, subsurface=0.18,
    )

    # 1. Vestibule — bulbous chamber connecting canals & cochlea base
    v_pivot = Vector((-0.85, 0.0, 0.25))
    bm = bmesh.new()
    add_ellipsoid(
        bm, Vector((0.0, 0.0, 0.0)), Vector((0.40, 0.34, 0.44)),
        u_segs=26, v_segs=18, rot_euler=(0.08, -0.22, 0.10),
    )
    # Vestibular swelling deeply nested into both vestibule and cochlear basal turn
    bridge_pts = catmull_rom_chain([
        Vector((0.02, 0.04, -0.08)),
        Vector((0.20, 0.04, -0.36)),
        Vector((0.46, 0.05, -0.72)),
        Vector((0.78, 0.08, -1.10)),
        Vector((1.02, 0.08, -1.34)),
    ], samples_per_seg=6)
    sweep_tube(bm, bridge_pts, [0.32, 0.28, 0.25, 0.24, 0.21], radial_segs=20)
    finalize_mesh_object("Vestibule", bm, col, mat_vest, v_pivot)

    # 2. Semicircular Canals (Anterior, Posterior, Lateral) with swollen ampullae
    def build_canal(name: str, pivot: Vector, ctrl_pts: list[Vector], ampulla_t: float = 0.14) -> None:
        bm_c = bmesh.new()
        uv_c = bm_c.loops.layers.uv.new("UVMap")
        pts = catmull_rom_chain(ctrl_pts, samples_per_seg=10)
        base_r = 0.095
        radii: list[float] = []
        n = len(pts)
        for i in range(n):
            t = i / max(1, n - 1)
            # Ampulla bulge near vestibular junction
            amp = 0.068 * math.exp(-((t - ampulla_t) / 0.095) ** 2)
            flare_end = 0.04 * (math.exp(-((t) / 0.07) ** 2) + math.exp(-((1.0 - t) / 0.07) ** 2))
            radii.append(base_r + amp + flare_end)
        sweep_tube(bm_c, pts, radii, radial_segs=18, uv_layer=uv_c)
        finalize_mesh_object(name, bm_c, col, mat_canals, pivot)

    # Anterior (Superior) canal — tall vertical arch sweeping up and slightly left-right
    ant_pivot = Vector((-0.72, -0.06, 0.62))
    build_canal("AnteriorCanal", ant_pivot, [
        Vector((-0.14, -0.08, -0.10)),
        Vector((-0.24, -0.16, 0.36)),
        Vector((0.02, -0.10, 0.92)),
        Vector((0.36, 0.02, 0.98)),
        Vector((0.52, 0.06, 0.56)),
        Vector((0.28, 0.04, 0.08)),
        Vector((0.04, 0.02, -0.18)),
    ], ampulla_t=0.14)

    # Posterior canal — tall perpendicular arch sweeping back-up-left
    post_pivot = Vector((-1.05, 0.22, 0.48))
    build_canal("PosteriorCanal", post_pivot, [
        Vector((0.06, -0.08, -0.14)),
        Vector((-0.16, 0.08, 0.26)),
        Vector((-0.12, 0.46, 0.72)),
        Vector((0.18, 0.52, 0.80)),
        Vector((0.40, 0.28, 0.44)),
        Vector((0.30, -0.02, -0.02)),
        Vector((0.16, -0.16, -0.20)),
    ], ampulla_t=0.15)

    # Lateral (Horizontal) canal — graceful outward loop sweeping left & forward
    lat_pivot = Vector((-1.10, -0.18, 0.22))
    build_canal("LateralCanal", lat_pivot, [
        Vector((0.14, -0.06, 0.04)),
        Vector((-0.18, -0.22, 0.20)),
        Vector((-0.56, -0.14, 0.22)),
        Vector((-0.62, 0.14, 0.04)),
        Vector((-0.34, 0.28, -0.10)),
        Vector((0.06, 0.18, -0.08)),
        Vector((0.24, 0.06, -0.02)),
    ], ampulla_t=0.16)

    # 3. Cochlea Cutaway Shell + 4. Basilar Membrane (shared origin for exact alignment)
    c_pivot = Vector((0.55, 0.0, -0.45))
    turns = 2.65
    n_steps = 200
    arc_segs = 16
    start_angle = -0.62 * math.pi  # basal turn starts at bottom-left meeting vestibule bridge
    total_angle = turns * 2.0 * math.pi

    def spiral_point_and_radius(s: float) -> tuple[Vector, float, float]:
        """s in [0, 1] from BASE (0) to APEX (1)."""
        theta = start_angle + s * total_angle
        # Smooth spiral tapering inward & slightly forward (-Y toward camera)
        outer_r = 1.04 * (1.0 - 0.80 * (s ** 0.88))
        tube_r = 0.275 * (1.0 - 0.62 * (s ** 0.92))
        y_depth = -0.58 * (s ** 1.05) + 0.06
        pos = Vector((math.cos(theta) * outer_r, y_depth, math.sin(theta) * outer_r))
        return pos, tube_r, theta

    spiral_pts: list[Vector] = []
    spiral_radii: list[float] = []
    for i in range(n_steps + 1):
        s = i / n_steps
        p, tr, _ = spiral_point_and_radius(s)
        spiral_pts.append(p)
        spiral_radii.append(tr)

    frames = compute_bishop_frames(spiral_pts, init_normal=Vector((0.0, -1.0, 0.0)))

    # Build thick cutaway spiral shell: omit front-facing ~128-degree window facing -Y camera
    bm_sh = bmesh.new()
    uv_sh = bm_sh.loops.layers.uv.new("UVMap")
    wall_thick = 0.032

    outer_rings: list[list[bmesh.types.BMVert]] = []
    inner_rings: list[list[bmesh.types.BMVert]] = []
    cam_dir = Vector((0.0, -1.0, 0.0))

    for i in range(n_steps + 1):
        s = i / n_steps
        p = spiral_pts[i]
        tr = spiral_radii[i]
        t_vec, n_vec, b_vec = frames[i]

        # Project cam_dir onto cross-section plane so cutaway window consistently faces viewer
        open_dir = cam_dir - t_vec * cam_dir.dot(t_vec)
        if open_dir.length < 1e-4:
            open_dir = n_vec
        else:
            open_dir.normalize()
        side_dir = t_vec.cross(open_dir).normalized()

        # Half-angle of open cutaway window (~62° on each side = 124° open)
        # Keep base entrance slightly more closed and smoothly open across main coil
        half_open = math.radians(60.0) * (0.55 + 0.45 * math.sin(min(1.0, s * 2.5) * 0.5 * math.pi))
        if s > 0.90:
            half_open *= max(0.25, 1.0 - (s - 0.90) / 0.12)

        o_ring: list[bmesh.types.BMVert] = []
        i_ring: list[bmesh.types.BMVert] = []
        wt = wall_thick * (0.55 + 0.45 * (1.0 - s))
        for j in range(arc_segs + 1):
            frac = j / arc_segs
            ang = half_open + frac * (2.0 * math.pi - 2.0 * half_open)
            radial = open_dir * math.cos(ang) + side_dir * math.sin(ang)
            o_ring.append(bm_sh.verts.new(p + radial * tr))
            i_ring.append(bm_sh.verts.new(p + radial * max(0.03, tr - wt)))
        outer_rings.append(o_ring)
        inner_rings.append(i_ring)

    # Outer wall, inner wall, and cutaway edge bevel caps
    for i in range(n_steps):
        u0, u1 = i / n_steps, (i + 1) / n_steps
        for j in range(arc_segs):
            v0, v1 = j / arc_segs, (j + 1) / arc_segs
            fo = bm_sh.faces.new((outer_rings[i][j], outer_rings[i + 1][j], outer_rings[i + 1][j + 1], outer_rings[i][j + 1]))
            fo.material_index = 0
            for loop, uvc in zip(fo.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_sh].uv = uvc

            fi = bm_sh.faces.new((inner_rings[i][j + 1], inner_rings[i + 1][j + 1], inner_rings[i + 1][j], inner_rings[i][j]))
            fi.material_index = 0
            for loop, uvc in zip(fi.loops, ((u0, v1), (u1, v1), (u1, v0), (u0, v0))):
                loop[uv_sh].uv = uvc

        # Cutaway rim thickness faces (gives crisp architectural section cut!)
        fr0 = bm_sh.faces.new((outer_rings[i][0], inner_rings[i][0], inner_rings[i + 1][0], outer_rings[i + 1][0]))
        fr0.material_index = 1
        fr1 = bm_sh.faces.new((inner_rings[i][-1], outer_rings[i][-1], outer_rings[i + 1][-1], inner_rings[i + 1][-1]))
        fr1.material_index = 1

    # Apex rounded cap
    apex_pt = spiral_pts[-1] + frames[-1][0] * 0.05
    add_ellipsoid(bm_sh, apex_pt, Vector((0.10, 0.09, 0.10)), u_segs=14, v_segs=10, mat_index=0)

    sh_obj = finalize_mesh_object("CochleaShell", bm_sh, col, mat_shell, c_pivot, recalc_normals=False)
    sh_obj.data.materials.append(mat_shell_rim)

    # 4. Basilar Membrane — narrow stiff base (UV.x = 1.0) -> wide flexible apex (UV.x = 0.0)
    bm_m = bmesh.new()
    uv_m = bm_m.loops.layers.uv.new("UVMap")
    col_layer = bm_m.loops.layers.color.new("Color")

    c_apex = hex_to_linear_rgb(PALETTE["bm_apex"])
    c_mid = hex_to_linear_rgb(PALETTE["bm_mid"])
    c_base = hex_to_linear_rgb(PALETTE["bm_base"])

    w_segs = 4
    rows: list[list[bmesh.types.BMVert]] = []
    # Store UV.x (Greenwood x: 1.0 at base -> 0.0 at apex) and RGB per longitudinal station
    station_u: list[float] = []
    station_rgb: list[tuple[float, float, float]] = []

    for i in range(n_steps + 1):
        s = i / n_steps               # 0 = base, 1 = apex
        x_greenwood = 1.0 - s         # 1.0 = base (~20 kHz), 0.0 = apex (~20 Hz)
        station_u.append(x_greenwood)

        if x_greenwood < 0.5:
            rgb = lerp_color3(c_apex, c_mid, x_greenwood * 2.0)
        else:
            rgb = lerp_color3(c_mid, c_base, (x_greenwood - 0.5) * 2.0)
        station_rgb.append(rgb)

        p = spiral_pts[i]
        tr = spiral_radii[i]
        # Anatomical ribbon width gradient: narrow at base (~0.068), wider at apex (~0.215)
        # Note: keep within local tube diameter at apex while visibly flaring relative to base!
        bm_width = lerp(0.072, 0.215, (s ** 0.72))
        bm_width = min(bm_width, tr * 1.48)

        # Orient ribbon radially across the spiral plane (inner modiolus -> outer wall)
        radial_out = Vector((p.x, 0.0, p.z))
        if radial_out.length < 1e-5:
            radial_out = Vector((1.0, 0.0, 0.0))
        else:
            radial_out.normalize()

        # Slight forward offset so ribbon sits cleanly in center of cutaway view
        center_off = p + Vector((0.0, -0.02, 0.0))
        row: list[bmesh.types.BMVert] = []
        for j in range(w_segs + 1):
            v_frac = j / w_segs  # 0 = inner modiolus, 1 = outer wall
            pos = center_off + radial_out * ((v_frac - 0.5) * bm_width)
            row.append(bm_m.verts.new(pos))
        rows.append(row)

    for i in range(n_steps):
        u0, u1 = station_u[i], station_u[i + 1]
        rgb0, rgb1 = station_rgb[i], station_rgb[i + 1]
        for j in range(w_segs):
            v0, v1 = j / w_segs, (j + 1) / w_segs
            f = bm_m.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]))
            uvs = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
            cols = (rgb0, rgb1, rgb1, rgb0)
            for loop, uvc, crgb in zip(f.loops, uvs, cols):
                loop[uv_m].uv = uvc
                loop[col_layer] = (crgb[0], crgb[1], crgb[2], 1.0)

    finalize_mesh_object("BasilarMembrane", bm_m, col, mat_bm, c_pivot, recalc_normals=False)

    # 5. Auditory Nerve (CN VIII) — braided golden fibers emerging cleanly from BEHIND
    #    the vestibule (+Y depth) and cochlear modiolus so cut ends are never visible in front.
    n_pivot = Vector((1.15, 0.0, 0.15))
    bm_n = bmesh.new()
    uv_n = bm_n.loops.layers.uv.new("UVMap")

    n_strands = 8
    for s_idx in range(n_strands):
        phase = 2.0 * math.pi * s_idx / n_strands
        r_bundle = 0.055 if s_idx < 5 else 0.095
        if s_idx < 5:
            # Cochlear fibers emerge from posterior modiolus center behind shell
            p0 = Vector((-0.62 + 0.04 * s_idx, 0.30 + 0.05 * math.sin(phase), -0.58 + 0.06 * math.cos(phase)))
            p_mid = Vector((0.35, 0.26 + 0.04 * math.sin(phase + 0.8), 0.12 + 0.08 * math.cos(phase + 0.8)))
        else:
            # Vestibular fibers emerge from posterior vestibule well behind canals
            p0 = Vector((-1.90, 0.28 + 0.06 * math.sin(phase), 0.12 + 0.07 * math.cos(phase)))
            p_mid = Vector((-0.35, 0.32 + 0.05 * math.sin(phase + 0.6), 0.34 + 0.06 * math.cos(phase + 0.6)))

        p_end = Vector((1.85, 0.08 + 0.05 * math.sin(phase + 1.8), 0.48 + 0.08 * math.cos(phase + 1.8)))
        ctrl: list[Vector] = []
        n_ctrl = 7
        for k in range(n_ctrl):
            t = k / (n_ctrl - 1)
            # Quadratic bezier through p0 -> p_mid -> p_end
            mt = 1.0 - t
            base = p0 * (mt * mt) + p_mid * (2.0 * mt * t) + p_end * (t * t)
            twist = phase + t * 2.4
            spread = r_bundle * (0.45 + 0.55 * math.sin(t * math.pi))
            wave = Vector((0.0, math.sin(twist) * spread * 0.7, math.cos(twist) * spread * 0.85))
            ctrl.append(base + wave)

        pts = catmull_rom_chain(ctrl, samples_per_seg=6)
        r_strand = 0.048 if s_idx % 2 == 0 else 0.040
        sweep_tube(
            bm_n, pts, [r_strand * 0.75, r_strand * 0.95, r_strand * 1.08, r_strand * 0.95],
            radial_segs=10, mat_index=(s_idx % 2), uv_layer=uv_n,
        )

    n_obj = finalize_mesh_object("AuditoryNerve", bm_n, col, mat_nerve, n_pivot)
    n_obj.data.materials.append(mat_nerve_light)

    return col


# ---------------------------------------------------------------------------
# glTF Export (isolated per collection via bpy.data linking)
# ---------------------------------------------------------------------------

def export_collection_glb(col: bpy.types.Collection, other_cols: list[bpy.types.Collection], out_path: Path) -> None:
    scene = bpy.context.scene
    removed: list[bpy.types.Collection] = []
    for oc in other_cols:
        if oc.name in scene.collection.children:
            scene.collection.children.unlink(oc)
            removed.append(oc)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_active_scene=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_vertex_color="ACTIVE",
        export_apply=True,
        export_cameras=False,
        export_lights=False,
    )

    for oc in removed:
        scene.collection.children.link(oc)


def report_collection_tris(col: bpy.types.Collection) -> int:
    total = 0
    print(f"\n=== Collection: {col.name} ===")
    for obj in col.objects:
        if obj.type != "MESH":
            continue
        tris = sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)
        total += tris
        print(f"  {obj.name:20s} tris={tris:6d}  pivot={tuple(round(v, 3) for v in obj.location)}")
    print(f"  TOTAL {col.name:14s} tris={total:6d}")
    return total


# ---------------------------------------------------------------------------
# Studio Lighting & 4K Headless EEVEE Renders
# ---------------------------------------------------------------------------

def aim_object_at(obj: bpy.types.Object, target: Vector) -> None:
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def setup_studio_lighting() -> bpy.types.Collection:
    light_col = make_collection("StudioRig")
    scene = bpy.context.scene

    # Soft warm ivory world ambient
    if scene.world is None:
        scene.world = bpy.data.worlds.new("StudioWorld")
    if scene.world.node_tree is None:
        scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg is not None:
        bg.inputs["Color"].default_value = hex_to_linear_rgba("#FBEFE2", 1.0)
        bg.inputs["Strength"].default_value = 0.28

    def add_area(name: str, loc: tuple[float, float, float], target: tuple[float, float, float],
                 energy: float, size: float, hex_col: str) -> None:
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = hex_to_linear_rgb(hex_col)
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        lobj.location = Vector(loc)
        aim_object_at(lobj, Vector(target))
        light_col.objects.link(lobj)

    # Warm museum-editorial 3-point softbox rig with stronger sculptural key-to-fill ratio
    add_area("KeyLight",    (-5.0, -5.8, 5.5), (0.6, 0.0, 0.0), energy=620.0, size=4.6, hex_col="#FFF7EC")
    add_area("FillLight",   (6.0, -4.5, 0.8),  (0.6, 0.0, 0.0), energy=150.0, size=7.5, hex_col="#FFE6D6")
    add_area("RimLight",    (3.2,  5.5, 5.2),  (0.6, 0.0, 0.0), energy=520.0, size=4.5, hex_col="#E2F4EE")
    add_area("BounceLight", (0.2, -3.2, -5.0), (0.6, 0.0, 0.0), energy=105.0, size=6.0, hex_col="#F9DFC2")

    return light_col


def configure_render_engine(res_x: int = 3840, res_y: int = 2160) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.compression = 15

    if hasattr(scene, "eevee"):
        eevee = scene.eevee
        if hasattr(eevee, "taa_render_samples"):
            eevee.taa_render_samples = 48
        if hasattr(eevee, "use_raytracing"):
            eevee.use_raytracing = False

    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Standard"
    scene.view_settings.exposure = 0.05


def set_collection_visibility(col: bpy.types.Collection, visible: bool) -> None:
    for obj in col.objects:
        obj.hide_render = not visible
        obj.hide_viewport = not visible


def render_shot(
    cam_obj: bpy.types.Object,
    out_path: Path,
    cam_loc: tuple[float, float, float],
    target: tuple[float, float, float],
    lens: float = 65.0,
    ortho_scale: float | None = None,
    shift_x: float = 0.0,
    shift_y: float = 0.0,
) -> None:
    cam_data = cam_obj.data
    if ortho_scale is not None:
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = ortho_scale
    else:
        cam_data.type = "PERSP"
        cam_data.lens = lens
    cam_data.shift_x = shift_x
    cam_data.shift_y = shift_y
    cam_data.clip_start = 0.05
    cam_data.clip_end = 100.0

    cam_obj.location = Vector(cam_loc)
    aim_object_at(cam_obj, Vector(target))
    bpy.context.scene.camera = cam_obj
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)
    print(f"Rendered 4K layer -> {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")


def main() -> None:
    clear_scene()
    oss_col = build_ossicles_rig()
    coc_col = build_cochlea_cutaway()

    t1 = report_collection_tris(oss_col)
    t2 = report_collection_tris(coc_col)
    print(f"\nCOMBINED TRIANGLES: {t1 + t2} (budget < 45000)")

    # Export isolated GLBs
    export_collection_glb(oss_col, [coc_col], MODELS_DIR / "ossicles_rig.glb")
    export_collection_glb(coc_col, [oss_col], MODELS_DIR / "cochlea_cutaway.glb")

    for name in ("ossicles_rig.glb", "cochlea_cutaway.glb"):
        p = MODELS_DIR / name
        print(f"Exported GLB -> {p} ({p.stat().st_size / 1024:.1f} KB)")

    # Set up lighting & camera for 4K transparent depth plates
    light_col = setup_studio_lighting()
    cam_data = bpy.data.cameras.new("RenderCam")
    cam_obj = bpy.data.objects.new("RenderCam", cam_data)
    light_col.objects.link(cam_obj)
    configure_render_engine(3840, 2160)

    # 1. s1_mid_ossicles: Midground Ossicles hero placed lower-left/mid-center leaving upper band open
    set_collection_visibility(oss_col, True)
    set_collection_visibility(coc_col, False)
    render_shot(
        cam_obj,
        RENDERS_DIR / "s1_mid_ossicles.png",
        cam_loc=(0.50, -10.8, 0.35),
        target=(0.82, 0.0, 0.02),
        lens=60.0,
        shift_x=0.14,
        shift_y=0.11,
    )

    # 2. s1_near_cochlea: Near-lens foreground Cochlea & Canals framed cleanly in bottom-right corner
    set_collection_visibility(oss_col, False)
    set_collection_visibility(coc_col, True)
    render_shot(
        cam_obj,
        RENDERS_DIR / "s1_near_cochlea.png",
        cam_loc=(0.20, -10.8, 0.35),
        target=(0.45, 0.0, 0.05),
        lens=56.0,
        shift_x=-0.24,
        shift_y=0.08,
    )

    # 3. s3_middle_ear_hero: Full unclipped Ossicles chain cleanly framed on right half
    set_collection_visibility(oss_col, True)
    set_collection_visibility(coc_col, False)
    render_shot(
        cam_obj,
        RENDERS_DIR / "s3_middle_ear_hero.png",
        cam_loc=(-0.25, -10.2, 0.65),
        target=(0.88, 0.0, 0.0),
        lens=62.0,
        shift_x=-0.16,
        shift_y=0.0,
    )

    # 4. s4_cochlea_hero: Full unclipped Cutaway Cochlea + Canals + Nerve on right half
    set_collection_visibility(oss_col, False)
    set_collection_visibility(coc_col, True)
    render_shot(
        cam_obj,
        RENDERS_DIR / "s4_cochlea_hero.png",
        cam_loc=(0.20, -11.6, 0.15),
        target=(0.42, 0.0, 0.02),
        lens=58.0,
        shift_x=-0.16,
        shift_y=0.01,
    )

    # 5. s4_near_nerve: Close-up golden auditory nerve + upper semicircular arch bled off right border
    set_collection_visibility(oss_col, False)
    set_collection_visibility(coc_col, True)
    render_shot(
        cam_obj,
        RENDERS_DIR / "s4_near_nerve.png",
        cam_loc=(2.15, -5.8, 0.45),
        target=(1.50, 0.10, 0.18),
        lens=66.0,
        shift_x=-0.12,
        shift_y=-0.06,
    )

    print("\nALL PHASE 1 BLENDER EXPORTS & 4K RENDERS COMPLETE.")


if __name__ == "__main__":
    main()
