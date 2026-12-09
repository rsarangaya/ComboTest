# Builds the game's characters in Blender and renders previews of them.
#   blender --background --python tools/blender/make_characters.py -- <glb_out_dir> <preview_dir> [export]
# Each character is a parameter set: build, skin, hair style and colour, eyes, outfit. The body is one smooth skinned mesh made with the
# Skin modifier and subdivision over a skeleton (built in an A-pose so arms and torso separate cleanly), with its own armature and
# weights. The head is a modelled cage, subdivided, with the anime face painted into a texture. Hair is built from shaped locks.
# Previews are rendered with a toon material and Freestyle outlines: a lineup of everyone, and the player in the animation poses.
import bpy, bmesh, math, sys, os, random
from mathutils import Vector, Quaternion, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if len(argv) > 0 else 'out'
PREV = argv[1] if len(argv) > 1 else OUT
EXPORT = 'export' in argv
os.makedirs(OUT, exist_ok=True)
os.makedirs(PREV, exist_ok=True)

ARM_A = math.radians(42.0)       # rest pose: arms this far out from the body (the game turns them down)

def lin(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

def srgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

# ── characters ───────────────────────────────────────────────────────────────
CHARS = {
    'player': dict(sex='m', height=1.0, build=1.0, skin='f4dccb', hair='messy', hair_col='1f2336', eye='c08a2c', brow='1f2336',
                   top='jacket', top_col='2c8c80', inner_col='f5f2ea', trim_col='f0bb45', sleeves='long',
                   bottom='pants', bottom_col='2e3039', shoes_col='f4f3ee', sole_col='d8413a', extras=['headphones', 'hood'], extra_col='e2463d'),
    'npc_mika': dict(sex='f', height=0.94, build=0.92, skin='f6e0d2', hair='long', hair_col='3b2620', eye='5a3a8c', brow='3b2620',
                     top='cardigan', top_col='e9d9b8', inner_col='ffffff', trim_col='9c7b52', sleeves='long',
                     bottom='skirt', bottom_col='2b3558', shoes_col='2a2226', sole_col='1a1418', socks_col='f4f4f4', extras=['ribbon'], extra_col='c8343e'),
    'npc_ren': dict(sex='m', height=1.02, build=1.05, skin='f0d2bb', hair='spiky', hair_col='e8c15a', eye='3a7ac8', brow='b8913a',
                    top='hoodie', top_col='c8443c', inner_col='c8443c', trim_col='f4f1ea', sleeves='long',
                    bottom='pants', bottom_col='3f5a85', shoes_col='f2f2f2', sole_col='303030', extras=['hood'], extra_col='c8443c'),
    'npc_aoi': dict(sex='f', height=0.92, build=0.9, skin='f3d6c2', hair='ponytail', hair_col='a1442e', eye='3f8a52', brow='7a3020',
                    top='tee', top_col='5aa86a', inner_col='5aa86a', trim_col='f4f1ea', sleeves='short',
                    bottom='shorts', bottom_col='4a6fa0', shoes_col='f6f6f6', sole_col='e06a4a', socks_col='ffffff', extras=[], extra_col='ffffff'),
    'npc_gen': dict(sex='m', height=0.98, build=1.15, skin='e9c6a8', hair='short', hair_col='9a9aa0', eye='4a4a52', brow='7a7a80',
                    top='coat', top_col='7a5236', inner_col='e8e2d4', trim_col='4a3222', sleeves='long',
                    bottom='pants', bottom_col='3a3a40', shoes_col='4a3022', sole_col='2a1a12', extras=['scarf'], extra_col='3a5a8a'),
    'npc_yui': dict(sex='f', height=0.9, build=0.88, skin='f7e2d6', hair='bob', hair_col='15151c', eye='9a2f3a', brow='15151c',
                    top='uniform', top_col='f6f6f4', inner_col='f6f6f4', trim_col='2a3a6a', sleeves='long',
                    bottom='skirt', bottom_col='5a5a66', shoes_col='3a2a22', sole_col='201510', socks_col='2a2a33', extras=['tie'], extra_col='c22e3a'),
    'npc_kofi': dict(sex='m', height=1.03, build=1.08, skin='7a4b32', hair='buzz', hair_col='1a1412', eye='3a2418', brow='1a1412',
                     top='tee', top_col='f0c23a', inner_col='f0c23a', trim_col='1f1f1f', sleeves='short',
                     bottom='shorts', bottom_col='5c6a3a', shoes_col='222222', sole_col='f2f2f2', socks_col='f2f2f2', extras=['cap'], extra_col='2a3a6a'),
}

# ── helpers ──────────────────────────────────────────────────────────────────
def material(name, hexc, image=None):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    col = (*lin(hexc), 1.0)
    m.diffuse_color = col
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    if bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = nt.nodes.get('Material Output') or nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs[0], out.inputs[0])
    bsdf.inputs['Base Color'].default_value = col
    bsdf.inputs['Roughness'].default_value = 1.0
    if image is not None:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = image
        tex.extension = 'EXTEND'
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    m['hex'] = hexc
    return m

def new_obj(name, bm_or_mesh, parent=None):
    me = bm_or_mesh
    if isinstance(bm_or_mesh, bmesh.types.BMesh):
        me = bpy.data.meshes.new(name)
        bm_or_mesh.to_mesh(me)
        bm_or_mesh.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if parent:
        ob.parent = parent
    for p in me.polygons:
        p.use_smooth = True
    return ob

def activate(ob):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)

def apply_mods(ob):
    activate(ob)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def tube(bm, path, rad, sides=10, ref=Vector((1, 0, 0)), cap0=True, cap1=True):
    """A tube along path with elliptical sections rad[i] = (a, b), smooth and with rounded ends. Returns the verts."""
    n = len(path)
    frames = []
    for i in range(n):
        if i == 0:
            t = path[1] - path[0]
        elif i == n - 1:
            t = path[-1] - path[-2]
        else:
            t = path[i + 1] - path[i - 1]
        t = t.normalized()
        side = ref - t * ref.dot(t)
        if side.length < 0.05:
            side = Vector((0, 1, 0)) - t * t.y
        side.normalize()
        frames.append((t, side, t.cross(side).normalized()))
    rings = []
    if cap0:
        t, sd, ot = frames[0]
        a, b = rad[0]
        l = max(a, b) * 0.9
        for k, s in ((1.0, 0.0), (0.85, 0.55), (0.6, 0.86)):
            rings.append((path[0] - t * l * k, sd, ot, a * s, b * s))
    for i in range(n):
        rings.append((path[i], frames[i][1], frames[i][2], rad[i][0], rad[i][1]))
    if cap1:
        t, sd, ot = frames[-1]
        a, b = rad[-1]
        l = max(a, b) * 0.9
        for k, s in ((0.6, 0.86), (0.85, 0.55), (1.0, 0.0)):
            rings.append((path[-1] + t * l * k, sd, ot, a * s, b * s))
    vs = []
    for c, sd, ot, a, b in rings:
        row = []
        for j in range(sides):
            ang = 2 * math.pi * j / sides
            row.append(bm.verts.new(c + sd * (math.cos(ang) * a) + ot * (math.sin(ang) * b)))
        vs.append(row)
    for k in range(len(vs) - 1):
        for j in range(sides):
            j2 = (j + 1) % sides
            try:
                bm.faces.new((vs[k][j], vs[k][j2], vs[k + 1][j2], vs[k + 1][j]))
            except ValueError:
                pass
    return vs

def ellipsoid(bm, centre, r, segs=16, rings=10):
    m = Matrix.Translation(centre) @ Matrix.Diagonal((r[0], r[1], r[2], 1.0))
    res = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0, matrix=m)
    return res['verts']

def ring(bm, centre, radius, thick, segs=24, sides=8, axis='Z', scale=(1, 1, 1)):
    for i in range(segs):
        pass
    pts = []
    for i in range(segs + 1):
        a = 2 * math.pi * i / segs
        p = Vector((math.cos(a) * radius * scale[0], math.sin(a) * radius * scale[1], 0))
        if axis == 'X':
            p = Vector((0, p.x, p.y))
        pts.append(centre + p)
    tube(bm, pts, [(thick, thick)] * len(pts), sides, Vector((0, 0, 1)) if axis == 'Z' else Vector((1, 0, 0)), False, False)

# ── skeleton ─────────────────────────────────────────────────────────────────
def skeleton(c):
    h = c['height']
    f = c['sex'] == 'f'
    sw = (0.165 if f else 0.185) * (0.95 + 0.05 * c['build'])
    hw = (0.098 if f else 0.09) * c['build'] ** 0.5
    J = {
        'hips': (0, 0, 0.95), 'spine': (0, -0.005, 1.08), 'chest': (0, -0.01, 1.26), 'upper': (0, -0.01, 1.365), 'neck': (0, 0.0, 1.425), 'neck_top': (0, 0.01, 1.5),
        'head_top': (0, 0.0, 1.8),
    }
    for s, sx in (('R', 1), ('L', -1)):
        sh = Vector((sw * sx, 0.0, 1.39))
        d = Vector((math.sin(ARM_A) * sx, 0, -math.cos(ARM_A)))
        J['shoulder.' + s] = tuple(sh)
        J['elbow.' + s] = tuple(sh + d * 0.28 + Vector((0, -0.01, 0)))
        J['wrist.' + s] = tuple(sh + d * 0.52)
        J['hand_tip.' + s] = tuple(sh + d * 0.6 + Vector((0, 0.005, 0)))
        J['hip.' + s] = (hw * sx, 0.0, 0.91)
        J['knee.' + s] = (hw * sx * 1.02, 0.012, 0.5)
        J['ankle.' + s] = (hw * sx * 1.02, -0.012, 0.09)
        J['toe.' + s] = (hw * sx * 1.05, 0.13, 0.035)
    return {k: Vector(v) * (1.0 if k in () else 1.0) for k, v in J.items()}, h

BONES = [  # name, head joint, tail joint, parent
    ('hips', 'hips', 'spine', None), ('spine', 'spine', 'chest', 'hips'), ('chest', 'chest', 'neck', 'spine'),
    ('neck', 'neck', 'neck_top', 'chest'), ('head', 'neck_top', 'head_top', 'neck'),
]
for s in ('L', 'R'):
    BONES += [('upperarm.' + s, 'shoulder.' + s, 'elbow.' + s, 'chest'), ('forearm.' + s, 'elbow.' + s, 'wrist.' + s, 'upperarm.' + s),
              ('hand.' + s, 'wrist.' + s, 'hand_tip.' + s, 'forearm.' + s), ('thigh.' + s, 'hip.' + s, 'knee.' + s, 'hips'),
              ('shin.' + s, 'knee.' + s, 'ankle.' + s, 'thigh.' + s), ('foot.' + s, 'ankle.' + s, 'toe.' + s, 'shin.' + s)]
PARENT = {b[0]: b[3] for b in BONES}

def build_armature(name, J):
    arm = bpy.data.armatures.new(name + '_rig')
    ob = bpy.data.objects.new(name, arm)
    bpy.context.collection.objects.link(ob)
    activate(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for bn, a, b, par in BONES:
        e = arm.edit_bones.new(bn)
        e.head = J[a]
        e.tail = J[b]
        e.roll = 0.0
        if par:
            e.parent = eb[par]
        eb[bn] = e
    # the shoulder bones start away from the chest bone's tail: keep them unconnected
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob

# ── body ─────────────────────────────────────────────────────────────────────
SKIN_EDGES = [('hips', 'spine'), ('spine', 'chest'), ('chest', 'upper'), ('upper', 'neck'), ('neck', 'neck_top')]
for s in ('L', 'R'):
    SKIN_EDGES += [('chest', 'shoulder.' + s), ('shoulder.' + s, 'elbow.' + s), ('elbow.' + s, 'wrist.' + s), ('wrist.' + s, 'hand_tip.' + s),
                   ('hips', 'hip.' + s), ('hip.' + s, 'knee.' + s), ('knee.' + s, 'ankle.' + s), ('ankle.' + s, 'toe.' + s)]

def radii(c):
    f = c['sex'] == 'f'
    b = c['build']
    R = {'hips': (0.15 if f else 0.14, 0.105), 'spine': (0.115 if f else 0.125, 0.09), 'chest': (0.145 if f else 0.16, 0.105 if f else 0.1),
         'upper': (0.115 if f else 0.125, 0.085), 'neck': (0.046, 0.048), 'neck_top': (0.044, 0.046), 'head_top': (0.01, 0.01)}
    for s in ('L', 'R'):
        R.update({'shoulder.' + s: (0.054, 0.054), 'elbow.' + s: (0.045, 0.045), 'wrist.' + s: (0.033, 0.03), 'hand_tip.' + s: (0.03, 0.02),
                  'hip.' + s: (0.09, 0.09), 'knee.' + s: (0.058, 0.06), 'ankle.' + s: (0.042, 0.046), 'toe.' + s: (0.04, 0.032)})
    return {k: (v[0] * b, v[1] * b) for k, v in R.items()}

def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length, t

def body(c, J, rig):
    names = [k for k in J if k != 'head_top']
    idx = {k: i for i, k in enumerate(names)}
    me = bpy.data.meshes.new(c['name'] + '_body')
    me.from_pydata([J[k] for k in names], [(idx[a], idx[b]) for a, b in SKIN_EDGES], [])
    ob = bpy.data.objects.new(c['name'] + '_body', me)
    bpy.context.collection.objects.link(ob)
    sk = ob.modifiers.new('skin', 'SKIN')
    sk.branch_smoothing = 0.6
    R = radii(c)
    for i, k in enumerate(names):
        sv = me.skin_vertices[0].data[i]
        sv.radius = R[k]
        sv.use_root = (k == 'hips')
    sub = ob.modifiers.new('sub', 'SUBSURF')
    sub.levels = 3
    sub.render_levels = 3
    apply_mods(ob)
    # bone segments, with radius for a surface distance
    segs = []
    for bn, a, b, par in BONES:
        if bn == 'head':
            continue
        segs.append((bn, J[a], J[b], (R[a][0] + R[b][0]) * 0.5 if bn != 'chest' else R['upper'][0]))
        if bn == 'chest':
            for s in ('L', 'R'):
                segs.append(('chest', J['chest'], J['shoulder.' + s], (R['chest'][0] + R['shoulder.' + s][0]) * 0.5))
    def nearest(p):
        best = None
        for bn, a, b, r in segs:
            d, t = seg_dist(p, a, b)
            sd = d - r
            if best is None or sd < best[1]:
                best = (bn, sd, t)
        return best
    # weights: the nearest bone, blended with its parent and children by distance
    groups = {bn: ob.vertex_groups.new(name=bn) for bn, *_ in BONES}
    kids = {}
    for bn, par in PARENT.items():
        if par:
            kids.setdefault(par, []).append(bn)
    segmap = {}
    for bn, a, b, r in segs:
        segmap.setdefault(bn, []).append((a, b, r))
    for v in me.vertices:
        p = v.co
        bn, sd, t = nearest(p)
        cand = [bn] + ([PARENT[bn]] if PARENT[bn] else []) + kids.get(bn, [])
        ws = []
        for cb in cand:
            if cb not in segmap:
                continue
            d = min(seg_dist(p, a, b)[0] - r for a, b, r in segmap[cb])
            ws.append((cb, 1.0 / (max(d, 0.004) ** 4)))
        tot = sum(w for _, w in ws)
        for cb, w in ws:
            if w / tot > 0.02:
                groups[cb].add([v.index], w / tot, 'REPLACE')
    # outfit colours by region
    f = c['sex'] == 'f'
    mats = {}
    def slot(key, hexc):
        if key not in mats:
            m = material(c['name'] + '_' + key, hexc)
            ob.data.materials.append(m)
            mats[key] = len(ob.data.materials) - 1
        return mats[key]
    waist = 0.99
    for poly in me.polygons:
        p = poly.center
        bn, sd, t = nearest(p)
        k = 'skin'
        z = p.z
        if bn in ('hips', 'spine', 'chest'):
            if z < waist:
                k = 'bottom' if c['bottom'] in ('pants', 'shorts') else ('skirt_body' if c['bottom'] == 'skirt' else 'bottom')
            elif z < waist + 0.045 and c['top'] in ('jacket', 'hoodie', 'cardigan', 'coat'):
                k = 'trim'
            elif z > 1.4 and c['top'] in ('tee', 'uniform'):
                k = 'skin'                     # the neckline
            else:
                k = 'top'
                if c['top'] in ('jacket', 'cardigan', 'coat') and abs(p.x) < 0.045 and p.y > 0.0 and z < 1.43:
                    k = 'inner'
                if c['top'] == 'uniform' and p.y > 0.0 and z > 1.3 and abs(p.x) < 0.07:
                    k = 'trim'
        elif bn == 'neck':
            k = 'skin' if not (c['top'] in ('hoodie', 'coat') and z < 1.45) else 'top'
        elif bn.startswith('upperarm'):
            k = 'top' if c['sleeves'] == 'long' or t < 0.45 else 'skin'
        elif bn.startswith('forearm'):
            k = ('trim' if t > 0.82 and c['top'] in ('jacket', 'hoodie', 'cardigan') else 'top') if c['sleeves'] == 'long' else 'skin'
        elif bn.startswith('hand'):
            k = 'skin'
        elif bn.startswith('thigh'):
            if c['bottom'] == 'pants':
                k = 'bottom'
            elif c['bottom'] == 'shorts':
                k = 'bottom' if t < 0.55 else 'skin'
            else:
                k = 'skin'
        elif bn.startswith('shin'):
            if c['bottom'] == 'pants':
                k = 'bottom'
            elif t > 0.45 and c.get('socks_col'):
                k = 'socks'
            else:
                k = 'skin'
            if t > 0.9:
                k = 'shoes'
        elif bn.startswith('foot'):
            k = 'sole' if p.z < 0.035 else 'shoes'
        col = {'skin': c['skin'], 'top': c['top_col'], 'inner': c['inner_col'], 'trim': c['trim_col'], 'bottom': c['bottom_col'],
               'skirt_body': c['bottom_col'], 'shoes': c['shoes_col'], 'sole': c['sole_col'], 'socks': c.get('socks_col', c['skin'])}[k]
        poly.material_index = slot(k, col)
    ob.parent = rig
    mod = ob.modifiers.new('rig', 'ARMATURE')
    mod.object = rig
    return ob

def attach(ob, rig, bone):
    """parent an object rigidly to a bone, keeping where it is (exports as a child of that bone)"""
    bpy.context.view_layer.update()
    b = rig.data.bones[bone]
    M = rig.matrix_world @ b.matrix_local @ Matrix.Translation((0, b.length, 0))   # bone children hang from the tail
    ob.parent = rig
    ob.parent_type = 'BONE'
    ob.parent_bone = bone
    ob.matrix_parent_inverse = M.inverted()

# ── head and face ────────────────────────────────────────────────────────────
HEAD_C = Vector((0, 0, 1.635))
HEAD_S = 1.1

def face_texture(c, size=512):
    """paint the face into an image: u = angle across the face, v = up it (radians), front of the head in the middle"""
    img = bpy.data.images.new(c['name'] + '_face', size, size, alpha=False)
    skin = srgb(c['skin'])
    shade = tuple(s * k for s, k in zip(skin, (0.93, 0.83, 0.83)))
    iris = srgb(c['eye'])
    brow = srgb(c['brow'])
    lash = (0.08, 0.05, 0.06)
    f = c['sex'] == 'f'
    ew = 0.2 if f else 0.19
    eh = 0.105 if f else 0.092
    px = [0.0] * (size * size * 4)
    def colour(u, v):
        col = skin
        for sd in (-1, 1):
            x = (u - sd * 0.36) / ew
            y = (v + 0.06 - x * sd * 0.015) / eh
            lid = 1 - x * x
            if abs(x) < 1 and -lid * 0.75 < y < lid * 0.85:
                col = (0.96, 0.95, 0.94)
                ix = (u - sd * 0.35) / (ew * 0.46)
                iy = (v + 0.075) / (eh * 1.12)
                r = math.hypot(ix, iy)
                if r < 1:
                    k = min(1, max(0, (iy + 0.8) / 1.4))
                    col = tuple(a * (1.35 - 0.95 * k) for a in iris)
                    if r < 0.45:
                        col = tuple(a * 0.18 for a in iris)
                    if math.hypot((u - sd * 0.35 + 0.03) / 0.022, (v - 0.035 + 0.06) / 0.026) < 1:
                        col = (1, 1, 1)
            if abs(x) < 1.1 and lid * 0.55 < y < lid * 0.85 + 0.5:
                col = lash
            if f and 0.9 < abs(x) < 1.25 and lid * 0.55 - 0.1 < y < 0.65 and x * sd > 0:
                col = lash
            if abs(x) < 0.8 and abs(y + lid * 0.75 + 0.12) < 0.09:
                col = tuple(a * 0.8 for a in skin)
            bx = (u - sd * 0.37) / 0.16
            bv = 0.075 + bx * sd * (0.03 if f else 0.045)
            if abs(bx) < 1 and abs(v - bv) < (0.014 if f else 0.02) - (bx * sd + 1) * 0.004:
                col = brow
            if f and math.hypot((u - sd * 0.43) / 0.1, (v + 0.24) / 0.045) < 1:
                col = tuple(a * 0.5 + b * 0.5 for a, b in zip(col, (0.98, 0.62, 0.6)))
        if abs(u) < 0.02 and -0.3 < v < -0.24:
            col = shade
        if abs(u) < (0.06 if f else 0.075) and abs(v + 0.43 + u * u * 1.2) < 0.009:
            col = (0.55, 0.26, 0.24) if f else (0.45, 0.24, 0.22)
        return col
    for j in range(size):
        for i in range(size):
            acc = [0.0, 0.0, 0.0]
            for sx, sy in ((0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)):
                u = ((i + sx) / size - 0.5) * 2.4
                v = ((j + sy) / size - 0.5) * 2.4
                cc = colour(u, v)
                acc[0] += cc[0]; acc[1] += cc[1]; acc[2] += cc[2]
            o = (j * size + i) * 4
            px[o] = acc[0] / 4; px[o + 1] = acc[1] / 4; px[o + 2] = acc[2] / 4; px[o + 3] = 1.0
    img.pixels = px
    img.pack()
    return img

def head(c, rig):
    rings = [[0.16, 0.05, 0.045, 0.06], [0.135, 0.1, 0.09, 0.115], [0.095, 0.128, 0.125, 0.145], [0.045, 0.136, 0.14, 0.155],
             [0.0, 0.133, 0.146, 0.15], [-0.04, 0.127, 0.148, 0.138], [-0.08, 0.114, 0.145, 0.118], [-0.115, 0.092, 0.138, 0.09],
             [-0.145, 0.062, 0.128, 0.06], [-0.168, 0.032, 0.115, 0.034]]
    f = c['sex'] == 'f'
    bm = bmesh.new()
    S = 12
    rows = []
    for r in rings:
        row = []
        for i in range(S):
            th = 2 * math.pi * i / S
            sn, cs = math.sin(th), math.cos(th)
            pf = 2.6 if cs > 0 else 2.0
            x = r[1] * (0.88 if f else 0.92) * math.copysign(abs(sn) ** (2 / pf), sn)
            y = (r[2] if cs > 0 else r[3]) * math.copysign(abs(cs) ** (2 / pf), cs)
            row.append(bm.verts.new((x, y, r[0] * (0.97 if f else 1.0))))
        rows.append(row)
    top = bm.verts.new((0, -0.008, 0.17))
    bot = bm.verts.new((0, 0.0, -0.15))
    for j in range(len(rows) - 1):
        for i in range(S):
            i2 = (i + 1) % S
            bm.faces.new((rows[j][i], rows[j][i2], rows[j + 1][i2], rows[j + 1][i]))
    for i in range(S):
        i2 = (i + 1) % S
        bm.faces.new((top, rows[0][i2], rows[0][i]))
        bm.faces.new((bot, rows[-1][i], rows[-1][i2]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = new_obj(c['name'] + '_head', bm)
    sub = ob.modifiers.new('sub', 'SUBSURF')
    sub.levels = 2
    apply_mods(ob)
    me = ob.data
    # a small nose
    for v in me.vertices:
        d = v.co.normalized()
        g = math.exp(-((d.x / 0.1) ** 2 + ((d.z + 0.2) / 0.16) ** 2)) if d.y > 0 else 0.0
        v.co += Vector((0, 0.022, -0.004)) * g
    # UVs: the face texture spans +-1.2 rad across and up the front of the head
    uvl = me.uv_layers.new(name='UVMap')
    for loop in me.loops:
        d = me.vertices[loop.vertex_index].co.normalized()
        u = math.atan2(d.x, d.y)
        vv = math.asin(max(-1, min(1, d.z)))
        uvl.data[loop.index].uv = (0.5 + u / 2.4, 0.5 + vv / 2.4)
    fm = bpy.data.materials.get(c['name'] + '_face')
    me.materials.append(fm if fm else material(c['name'] + '_face', c['skin'], face_texture(c)))
    for p in me.polygons:
        p.use_smooth = True
    ob.scale = (HEAD_S, HEAD_S, HEAD_S)
    ob.location = HEAD_C
    # ears
    bm = bmesh.new()
    for sx in (-1, 1):
        ellipsoid(bm, Vector((0.122 * sx * (0.95 if f else 1), 0.0, -0.02)), (0.016, 0.03, 0.034), 10, 7)
    ears = new_obj(c['name'] + '_ears', bm)
    ears.data.materials.append(material(c['name'] + '_skin', c['skin']))
    ears.scale = ob.scale
    ears.location = HEAD_C
    attach(ob, rig, 'head')
    attach(ears, rig, 'head')
    return ob

# ── hair ─────────────────────────────────────────────────────────────────────
def lock(bm, start, d, length, width, droop=0.5, flat=0.55, segs=5):
    d = d.normalized()
    pts = [start]
    p = start.copy()
    cur = d.copy()
    for i in range(segs - 1):
        cur = (cur + Vector((0, 0, -droop * 0.45))).normalized()
        p = p + cur * length / (segs - 1)
        pts.append(p)
    rad = []
    for i in range(segs):
        k = i / (segs - 1)
        w = width * (1 - k) ** 0.8 + 0.003
        rad.append((w, w * flat))
    ref = Vector((0, 0, 1)) if abs(d.z) < 0.8 else Vector((1, 0, 0))
    tube(bm, pts, rad, 8, ref.cross(d) if abs(d.z) < 0.8 else ref, True, False)

def hair(c, rig):
    style = c['hair']
    rnd = random.Random(sum(ord(ch) for ch in c['name']))
    bm = bmesh.new()
    # head-local space (before the head scale): centre at 0, front is +y
    def on_head(th, ph, k=0.93):
        t, p = math.radians(th), math.radians(ph)
        n = Vector((math.sin(t) * math.cos(p), math.cos(t) * math.cos(p), math.sin(p)))
        return n, Vector((n.x * 0.125, n.y * 0.14, n.z * 0.155 + 0.02)) * k
    # the cap reaches forward to a hairline just above the brows, so the forehead never shows between fringe locks
    cap_r = (0.14, 0.152, 0.165)
    if style != 'buzz':
        ellipsoid(bm, Vector((0, 0.0, 0.07)), cap_r, 24, 16)
    capc = Vector((0, 0.0, 0.07))
    def surface_lock(th0, ph0, ph1, drift, tip, width, lift=1.035):
        """a lock lying on the cap: from the crown (ph0) down over the head to ph1, then a free tip falling below the hairline"""
        pts = []
        n = 7
        for i in range(n):
            k = i / (n - 1)
            ph = math.radians(ph0 + (ph1 - ph0) * k)
            th = math.radians(th0 + drift * k)
            d = Vector((math.sin(th) * math.cos(ph), math.cos(th) * math.cos(ph), math.sin(ph)))
            pts.append(capc + Vector((d.x * cap_r[0], d.y * cap_r[1], d.z * cap_r[2])) * lift)
        t = (pts[-1] - pts[-2]).normalized()
        down = (t + Vector((0, 0.25, -0.6))).normalized()
        pts.append(pts[-1] + down * tip * 0.5)
        pts.append(pts[-1] + (down + Vector((0, 0, -0.3))).normalized() * tip * 0.5)
        rad = []
        m = len(pts)
        for i in range(m):
            k = i / (m - 1)
            w = width * (1.0 - 0.15 * k) if k < 0.7 else width * (1.0 - k) / 0.3 * 0.85 + 0.003
            rad.append((w, w * 0.35))
        mid = pts[m // 2]
        nrm = (mid - capc).normalized()
        tan = (pts[m // 2 + 1] - pts[m // 2 - 1]).normalized()
        tube(bm, pts, rad, 8, tan.cross(nrm), True, False)
    def add(th, ph, flow, length, width, droop, flat=0.55):
        n, s = on_head(th, ph)
        lock(bm, s, n * 0.15 + flow.normalized(), length, width, droop, flat)
    if style == 'buzz':
        ellipsoid(bm, Vector((0, -0.01, 0.02)), (0.13, 0.145, 0.158), 20, 14)
    if style in ('messy', 'spiky', 'short'):
        fr = [-56, -44, -32, -21, -10, 1, 12, 23, 34, 45, 56]
        ln = [0.15, 0.12, 0.1, 0.12, 0.09, 0.16, 0.09, 0.12, 0.1, 0.12, 0.14] if style == 'messy' else ([0.1] * 11 if style == 'short' else [0.12] * 11)
        if style == 'messy':
            # the fringe lies over the head from the crown and sweeps a little to one side, ending in points over the brows
            for i, t in enumerate([-62, -50, -38, -26, -14, -2, 10, 22, 34, 46, 58]):
                tip = [0.06, 0.05, 0.07, 0.04, 0.08, 0.05, 0.1, 0.045, 0.07, 0.05, 0.065][i]
                surface_lock(t + 8, 78, 8 + rnd.uniform(-3, 3), -16 + rnd.uniform(-6, 6), tip, 0.058 + rnd.uniform(-0.006, 0.006))
        else:
            for i, t in enumerate(fr):
                add(t, 50 + rnd.uniform(-3, 3), Vector((math.sin(math.radians(t)) * 0.3 + rnd.uniform(-0.12, 0.12), 0.55, -1.0)), ln[i], 0.05, rnd.uniform(0.35, 0.7))
        for sd in (-1, 1):
            add(76 * sd, 30, Vector((0.05 * sd, 0.12, -1)), 0.2 if style == 'messy' else 0.12, 0.046, 0.6)
            add(100 * sd, 26, Vector((0.05 * sd, -0.08, -1)), 0.19 if style == 'messy' else 0.11, 0.046, 0.6)
            add(122 * sd, 30, Vector((0.15 * sd, -0.3, -0.95)), 0.18 if style != 'short' else 0.1, 0.05, 0.55)
        for t in (140, 160, 180, 200, 220):
            tr = math.radians(t)
            add(t, 34, Vector((math.sin(tr) * 0.25, math.cos(tr) * 0.3, -0.85)), (0.19 if style != 'short' else 0.1) + rnd.uniform(-0.02, 0.03), 0.056, 0.5)
        crown = (0.15, 0.6) if style != 'spiky' else (0.75, 0.15)
        for t in (-75, -35, 0, 35, 75, 115, 150, 180, 210, 245):
            tr = math.radians(t)
            add(t, 62 + rnd.uniform(-6, 8), Vector((math.sin(tr) * 0.5, -0.75 + math.cos(tr) * 0.3, crown[0])), (0.14 if style != 'spiky' else 0.17) + rnd.uniform(0, 0.05), 0.05, crown[1])
        if style == 'messy':
            for k in range(2):
                sx = 0.012 if k == 0 else -0.02
                tube(bm, [Vector((sx, -0.02, 0.17)), Vector((sx + 0.005, -0.04, 0.235)), Vector((sx + 0.02, 0.0, 0.27)), Vector((sx + 0.035, 0.05 - k * 0.02, 0.26))],
                     [(0.012, 0.008), (0.01, 0.007), (0.007, 0.005), (0.002, 0.002)], 6, Vector((1, 0, 0)), True, False)
    if style in ('long', 'ponytail', 'bob'):
        # a fringe: straight-cut for the bob, side-swept otherwise
        for i, t in enumerate([-48, -32, -16, 0, 16, 32, 48]):
            l = 0.11 if style == 'bob' else [0.14, 0.1, 0.12, 0.09, 0.12, 0.11, 0.14][i]
            add(t, 52, Vector((math.sin(math.radians(t)) * 0.2, 0.5, -1.0)), l, 0.055, 0.45)
        if style == 'long':
            for t in range(60, 301, 20):
                tr = math.radians(t)
                n, s = on_head(t, 18)
                lock(bm, s, Vector((math.sin(tr) * 0.2, math.cos(tr) * 0.25, -1.0)), 0.48 + rnd.uniform(-0.03, 0.04), 0.06, 0.05, 0.45, 6)
            for sd in (-1, 1):
                n, s = on_head(70 * sd, 20)
                lock(bm, s, Vector((0.12 * sd, 0.1, -1)), 0.4, 0.045, 0.05, 0.45, 6)
        elif style == 'bob':
            for t in range(60, 301, 20):
                tr = math.radians(t)
                n, s = on_head(t, 20)
                lock(bm, s, Vector((math.sin(tr) * 0.3, math.cos(tr) * 0.3, -1.0)), 0.2, 0.065, 0.1, 0.45)
        else:
            for t in range(70, 291, 30):
                tr = math.radians(t)
                n, s = on_head(t, 25)
                lock(bm, s, Vector((math.sin(tr) * 0.25, math.cos(tr) * 0.25, -1.0)), 0.11, 0.05, 0.2)
            tube(bm, [Vector((0, -0.16, 0.08)), Vector((0, -0.23, 0.07)), Vector((0, -0.27, -0.02)), Vector((0, -0.27, -0.14)), Vector((0, -0.24, -0.26))],
                 [(0.05, 0.045), (0.06, 0.05), (0.055, 0.047), (0.04, 0.035), (0.004, 0.004)], 10, Vector((1, 0, 0)), True, False)
            ring(bm, Vector((0, -0.17, 0.08)), 0.03, 0.012, 16, 6, 'X')
    for f in bm.faces:
        f.smooth = True
    ob = new_obj(c['name'] + '_hair', bm)
    ob.data.materials.append(material(c['name'] + '_hair', c['hair_col']))
    if style == 'ponytail':
        pass
    ob.scale = (HEAD_S, HEAD_S, HEAD_S)
    ob.location = HEAD_C
    attach(ob, rig, 'head')
    return ob

# ── extras ───────────────────────────────────────────────────────────────────
def extras(c, J, rig):
    out = []
    for e in c['extras']:
        bm = bmesh.new()
        bone = 'chest'
        col = c['extra_col']
        if e == 'headphones':
            ring(bm, Vector((0, 0.0, 1.475)), 0.1, 0.012, 28, 8)
            for sx in (-1, 1):
                tube(bm, [Vector((0.105 * sx, 0.03, 1.48)), Vector((0.125 * sx, 0.03, 1.48))], [(0.045, 0.045), (0.045, 0.045)], 16, Vector((0, 0, 1)))
            bone = 'neck'
        elif e == 'hood':
            ellipsoid(bm, Vector((0, -0.12, 1.42)), (0.13, 0.075, 0.075), 16, 10)
            col = c['top_col']
        elif e == 'scarf':
            ring(bm, Vector((0, 0.0, 1.45)), 0.075, 0.03, 24, 10)
            tube(bm, [Vector((0.05, 0.07, 1.44)), Vector((0.06, 0.1, 1.3)), Vector((0.065, 0.105, 1.18))], [(0.03, 0.012)] * 3, 8, Vector((1, 0, 0)))
            bone = 'neck'
        elif e == 'ribbon':
            for sx in (-1, 1):
                ellipsoid(bm, Vector((0.03 * sx, 0.12, 1.33)), (0.03, 0.012, 0.022), 10, 6)
            ellipsoid(bm, Vector((0, 0.125, 1.33)), (0.012, 0.012, 0.012), 8, 6)
        elif e == 'tie':
            tube(bm, [Vector((0, 0.11, 1.38)), Vector((0, 0.118, 1.28)), Vector((0, 0.115, 1.17))], [(0.018, 0.005), (0.026, 0.005), (0.004, 0.003)], 6, Vector((1, 0, 0)))
        elif e == 'cap':
            ellipsoid(bm, Vector((0, -0.005, 0.07)), (0.145, 0.158, 0.11), 20, 10)
            tube(bm, [Vector((0, 0.12, 0.07)), Vector((0, 0.22, 0.055))], [(0.11, 0.008), (0.1, 0.006)], 12, Vector((1, 0, 0)), False, False)
            bone = 'head'
        for f in bm.faces:
            f.smooth = True
        ob = new_obj(c['name'] + '_' + e, bm)
        ob.data.materials.append(material(c['name'] + '_' + e, col))
        if bone == 'head':
            ob.scale = (HEAD_S, HEAD_S, HEAD_S)
            ob.location = HEAD_C
        attach(ob, rig, bone)
        out.append(ob)
    if c['sex'] == 'f':
        bm = bmesh.new()
        for sx in (-1, 1):
            ellipsoid(bm, Vector((0.05 * sx, 0.055, 1.265)), (0.055, 0.042, 0.05), 14, 9)
        for f2 in bm.faces:
            f2.smooth = True
        ob = new_obj(c['name'] + '_chest', bm)
        ob.data.materials.append(material(c['name'] + '_top', c['top_col']))
        attach(ob, rig, 'chest')
        out.append(ob)
    if c['bottom'] == 'skirt':
        bm = bmesh.new()
        res = bmesh.ops.create_cone(bm, cap_ends=False, cap_tris=False, segments=24, radius1=0.2, radius2=0.155, depth=0.26,
                                    matrix=Matrix.Translation((0, 0, 0.88)))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.01)
        for v in bm.verts:                    # pleats
            a = math.atan2(v.co.y, v.co.x)
            k = (0.99 - v.co.z) / 0.26
            r = Vector((v.co.x, v.co.y, 0))
            v.co += r.normalized() * (0.008 * math.sin(a * 12) * max(k, 0))
        for f in bm.faces:
            f.smooth = True
        ob = new_obj(c['name'] + '_skirt', bm)
        ob.data.materials.append(material(c['name'] + '_bottom', c['bottom_col']))
        attach(ob, rig, 'hips')
        out.append(ob)
    if c['top'] in ('coat',):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=False, cap_tris=False, segments=24, radius1=0.2, radius2=0.165, depth=0.38,
                              matrix=Matrix.Translation((0, 0, 0.86)))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.01)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().y > 0.12 and abs(f.calc_center_median().x) < 0.05], context='FACES')
        for f in bm.faces:
            f.smooth = True
        ob = new_obj(c['name'] + '_coattails', bm)
        ob.data.materials.append(material(c['name'] + '_top', c['top_col']))
        attach(ob, rig, 'hips')
        out.append(ob)
    return out

# ── poses (same angles as the game: x swings forward/back, z spreads out, y twists; arms counted from hanging down) ──
POSES = {
    'idle':   {'upperarm': (0.05, 0.08, 0), 'forearm': (0.15, 0, 0)},
    'run_a':  {'hips': (0, 0, 0.15), 'chest': (-0.25, 0, -0.3), 'head': (0.2, 0, 0.12), 'thigh.L': (0.95, 0, 0), 'shin.L': (-0.35, 0, 0),
               'thigh.R': (-0.55, 0, 0), 'shin.R': (-1.5, 0, 0), 'foot.R': (0.4, 0, 0), 'upperarm.L': (-0.75, 0.15, 0), 'forearm.L': (1.3, 0, 0),
               'upperarm.R': (0.85, 0.12, 0), 'forearm.R': (1.5, 0, 0), '_drop': 0.04},
    'sprint': {'hips': (0, 0, -0.2), 'spine': (-0.25, 0, 0), 'chest': (-0.2, 0, 0.35), 'head': (0.4, 0, -0.15), 'thigh.R': (1.25, 0, 0), 'shin.R': (-1.1, 0, 0),
               'thigh.L': (-0.75, 0, 0), 'shin.L': (-1.6, 0, 0), 'foot.L': (0.5, 0, 0), 'upperarm.R': (-1.0, 0.18, 0), 'forearm.R': (1.4, 0, 0),
               'upperarm.L': (1.25, 0.15, 0), 'forearm.L': (1.6, 0, 0), '_drop': 0.08},
    'slide':  {'hips': (0.5, 0, 0.25), 'spine': (0.15, 0, 0), 'chest': (0.0, 0, -0.2), 'head': (-0.55, 0, -0.1), 'thigh.R': (1.15, 0.05, 0), 'shin.R': (-0.1, 0, 0),
               'thigh.L': (0.55, -0.35, 0), 'shin.L': (-2.0, 0, 0), 'upperarm.L': (-0.4, 0.75, 0), 'forearm.L': (0.2, 0, 0),
               'upperarm.R': (0.9, 0.3, 0), 'forearm.R': (0.6, 0, 0), '_drop': 0.55},
    'jump':   {'spine': (-0.1, 0, 0), 'head': (0.1, 0, 0), 'thigh.R': (1.3, 0, 0), 'shin.R': (-1.9, 0, 0), 'thigh.L': (0.25, 0, 0), 'shin.L': (-0.7, 0, 0),
               'upperarm.R': (-0.4, 0.5, 0), 'forearm.R': (0.6, 0, 0), 'upperarm.L': (1.8, 0.3, 0), 'forearm.L': (0.5, 0, 0)},
    'fall':   {'spine': (0.1, 0, 0), 'thigh.R': (0.5, 0.1, 0), 'shin.R': (-0.8, 0, 0), 'thigh.L': (0.05, -0.1, 0), 'shin.L': (-0.4, 0, 0),
               'upperarm.R': (0.3, 1.2, 0), 'forearm.R': (0.6, 0, 0), 'upperarm.L': (0.3, 1.2, 0), 'forearm.L': (0.6, 0, 0)},
    'climb':  {'spine': (-0.05, 0, 0), 'head': (-0.35, 0, 0), 'upperarm.R': (2.9, 0.15, 0), 'forearm.R': (0.35, 0, 0), 'upperarm.L': (2.2, 0.2, 0), 'forearm.L': (1.1, 0, 0),
               'thigh.R': (1.2, 0, 0), 'shin.R': (-1.6, 0, 0), 'thigh.L': (0.35, 0, 0), 'shin.L': (-0.6, 0, 0)},
    'mantle': {'hips': (-0.35, 0, 0), 'spine': (-0.2, 0, 0), 'head': (0.45, 0, 0), 'upperarm.R': (0.55, 0.15, 0), 'forearm.R': (-0.15, 0, 0), 'upperarm.L': (0.55, 0.15, 0), 'forearm.L': (-0.15, 0, 0),
               'thigh.R': (1.9, 0.15, 0), 'shin.R': (-2.2, 0, 0), 'foot.R': (0.4, 0, 0), 'thigh.L': (0.2, -0.05, 0), 'shin.L': (-0.5, 0, 0), '_drop': 0.05},
}

def pose(rig, name):
    P = POSES[name]
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion()
        pb.location = (0, 0, 0)
    for pb in rig.pose.bones:
        bn = pb.name
        side = 1 if bn.endswith('.R') else (-1 if bn.endswith('.L') else 0)
        key = bn if bn in P else bn.split('.')[0]
        x, z, y = P.get(key, (0, 0, 0))
        if bn.startswith('upperarm'):
            z = (z - ARM_A) * side     # from the A-pose down to hanging; positive spreads outward on both sides
        elif side:
            z = z * side
        rest = pb.bone.matrix_local.to_3x3()
        inv = rest.inverted()
        qx = Quaternion(inv @ Vector((1, 0, 0)), x)
        qz = Quaternion(inv @ Vector((0, -1, 0)), z)
        qy = Quaternion(inv @ Vector((0, 0, 1)), y)
        pb.rotation_quaternion = qy @ qx @ qz
    rig.location.z = -P.get('_drop', 0.0)

# ── preview rendering ────────────────────────────────────────────────────────
def toon_preview_materials():
    for m in bpy.data.materials:
        nt = m.node_tree
        if nt is None or m.get('toon'):
            continue
        bsdf = nt.nodes.get('Principled BSDF')
        tex = next((n for n in nt.nodes if n.type == 'TEX_IMAGE'), None)
        out = nt.nodes.get('Material Output')
        dif = nt.nodes.new('ShaderNodeBsdfDiffuse')
        s2r = nt.nodes.new('ShaderNodeShaderToRGB')
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.interpolation = 'CONSTANT'
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = (0.5, 0.46, 0.72, 1)
        ramp.color_ramp.elements[1].position = 0.12
        ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
        mix = nt.nodes.new('ShaderNodeMixRGB')
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 1.0
        if tex:
            nt.links.new(tex.outputs['Color'], mix.inputs[1])
        else:
            mix.inputs[1].default_value = bsdf.inputs['Base Color'].default_value
        em = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(dif.outputs[0], s2r.inputs[0])
        nt.links.new(s2r.outputs['Color'], ramp.inputs['Fac'])
        nt.links.new(ramp.outputs['Color'], mix.inputs[2])
        nt.links.new(mix.outputs[0], em.inputs[0])
        nt.links.new(em.outputs[0], out.inputs['Surface'])
        m['toon'] = 1

def setup_render(w, h):
    sc = bpy.context.scene
    try:
        sc.render.engine = 'BLENDER_EEVEE'
    except Exception:
        sc.render.engine = 'BLENDER_EEVEE_NEXT'
    sc.render.resolution_x = w
    sc.render.resolution_y = h
    sc.render.film_transparent = False
    sc.render.use_freestyle = True
    sc.render.line_thickness_mode = 'ABSOLUTE'
    sc.render.line_thickness = 1.4
    sc.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    wn = world.node_tree
    bg = wn.nodes['Background']
    bg.inputs[0].default_value = (*lin('aac8ee'), 1)
    lp = wn.nodes.new('ShaderNodeLightPath')
    mixw = wn.nodes.new('ShaderNodeMixShader')
    black = wn.nodes.new('ShaderNodeBackground')
    black.inputs[1].default_value = 0.0
    wn.links.new(lp.outputs['Is Camera Ray'], mixw.inputs[0])
    wn.links.new(black.outputs[0], mixw.inputs[1])
    wn.links.new(bg.outputs[0], mixw.inputs[2])
    wn.links.new(mixw.outputs[0], wn.nodes['World Output'].inputs[0])
    sc.world = world
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(55), math.radians(0), math.radians(205))
    bpy.context.collection.objects.link(sun)
    ls = sc.view_layers[0].freestyle_settings.linesets
    if len(ls) == 0:
        ls.new('lines')
    if ls[0].linestyle is None:
        ls[0].linestyle = bpy.data.linestyles.new('ink')
    ls[0].linestyle.color = (0.1, 0.07, 0.12)
    ls[0].select_by_edge_types = True
    ls[0].select_crease = False
    ls[0].select_silhouette = True
    ls[0].select_border = True

def render(path, cam_loc, target, lens=50, ortho=None):
    sc = bpy.context.scene
    cam = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    if cam.name not in sc.objects:
        bpy.context.collection.objects.link(cam)
    cam.location = cam_loc
    d = Vector(target) - Vector(cam_loc)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    if ortho:
        cam.data.type = 'ORTHO'
        cam.data.ortho_scale = ortho
    else:
        cam.data.type = 'PERSP'
        cam.data.lens = lens
    sc.camera = cam
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)

# ── build ────────────────────────────────────────────────────────────────────
def build(name, offset=Vector()):
    c = dict(CHARS[name])
    c['name'] = name
    J, h = skeleton(c)
    rig = build_armature(name, J)
    body(c, J, rig)
    head(c, rig)
    hair(c, rig)
    extras(c, J, rig)
    rig.scale = (c['height'],) * 3
    rig.location = offset
    return rig

def export(rig, path):
    activate(rig)
    for ch in rig.children_recursive:
        ch.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_skins=True, export_animations=False, export_yup=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
names = list(CHARS.keys())
rigs = {}
for i, n in enumerate(names):
    rigs[n] = build(n, Vector(((i - (len(names) - 1) / 2) * 0.75, 0, 0)))
if EXPORT:
    for n, r in rigs.items():
        loc = r.location.copy()
        r.location = (0, 0, 0)
        export(r, os.path.join(OUT, n + '.glb'))
        r.location = loc
for r in rigs.values():
    pose(r, 'idle')
toon_preview_materials()
setup_render(1800, 900)
render(os.path.join(PREV, 'lineup_front.png'), (0, 7.5, 1.05), (0, 0, 0.95), 50)
render(os.path.join(PREV, 'lineup_34.png'), (4.5, 6.0, 1.3), (0, 0, 0.95), 50)
# close-ups of the player's head
p = rigs['player']
px = p.location.x
setup_render(900, 900)
render(os.path.join(PREV, 'player_face.png'), (px + 0.0, 0.95, 1.66), (px, 0, 1.64), 85)
render(os.path.join(PREV, 'player_face34.png'), (px + 0.62, 0.72, 1.67), (px, 0, 1.64), 85)
# the player in the animation poses, side by side
for n, r in rigs.items():
    if n != 'player':
        for ch in r.children_recursive:
            ch.hide_render = True
order = ['idle', 'run_a', 'sprint', 'jump', 'fall', 'slide', 'climb', 'mantle']
copies = []
for k, pn in enumerate(order):
    if k == 0:
        r = p
    else:
        r = build('player', Vector())
        toon_preview_materials()
    r.location.x = (k - (len(order) - 1) / 2) * 1.05
    r.rotation_euler.z = -1.25          # turned to show the side
    pose(r, pn)
    copies.append(r)
setup_render(2400, 800)
render(os.path.join(PREV, 'player_poses.png'), (0, 11.0, 1.1), (0, 0, 0.85), 40)
print('done')
