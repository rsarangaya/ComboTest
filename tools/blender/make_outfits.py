# Town NPCs with proper outfits, built on the VRoid sample models.
#   blender --background --python tools/blender/make_outfits.py -- <vrm_dir> <out_dir> [export]
# For each role: a base model; garments recoloured with a gradient map (keeps the fabric's folds and shading); garment details painted
# into the textures at real body positions (each texture's texel-to-3D map is baked with Cycles, so "a white V of shirt under the
# jacket, 14 cm wide at the collar" lands where it should whatever the UV layout); and modelled accessories attached to bones
# (briefcase, duty belt, badge, radio, caps, cane, bags...). Renders a labelled lineup and close-ups; optionally exports .glb files.
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Quaternion, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = argv[0], argv[1]
EXPORT = 'export' in argv
os.makedirs(OUT, exist_ok=True)

def hexc(h):
    h = h.lstrip('#')
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

# ── roles ────────────────────────────────────────────────────────────────────
# recolour: {material keyword: (dark, light)}; paint: {material keyword: [ops]}; extras: accessory names
ROLES = [
    dict(role='Police officer', base='AvatarSample_C', scale=1.0,
         recolour={'Tops': ('0a1328', '2c4682'), 'Bottoms': ('080e1c', '24304c'), 'Shoes': ('0a0a0c', '3a3a40')},
         paint={'Tops': [('buttons', 'd8a83a', 5), ('pockets', '0c1838'), ('epaulettes', '0a1020'), ('cuffs', '0a1020')],
                'Bottoms': [('leg_stripe', '6ea0e0', 0.008)]},
         extras=['police_cap', 'duty_belt', 'badge', 'radio']),
    dict(role='Police officer (f)', base='Sendagaya_Shibu', scale=1.03,
         recolour={'Tops': ('0a1328', 'c4d6f2'), 'Bottoms': ('080e1c', '24304c')},
         paint={}, extras=['police_cap', 'duty_belt', 'badge', 'radio']),
    dict(role='Office worker', base='AvatarSample_C', scale=1.0, donor=('HairSample_Male', ['Bottoms', 'Shoes']),
         recolour={'Tops': ('141619', '4a4e58'), 'Bottoms': ('121417', '3c4048'), 'Shoes': ('0a0808', '3a2a22'), 'Hair': ('24180f', '6a4a32')},
         paint={'Tops': [('vneck', 'f4f4f6', 0.17, 0.085), ('tie', '7a1a28', 0.17), ('lapels', '0e1012', 0.17, 0.085), ('buttons', '0e1012', 2), ('pockets', '2a2d33')]},
         extras=['briefcase']),
    dict(role='Elderly man', base='HairSample_Male', scale=0.97,
         recolour={'Hair': ('9c9ca4', 'f2f2f6'), 'Tops': ('3a2a1c', 'a88a64'), 'Bottoms': ('26221e', '625a50')},
         paint={'Tops': [('vneck', 'b8cce6', 0.14, 0.07), ('buttons', '2a1c12', 5), ('pockets', '5a4430')]},
         extras=['glasses', 'flat_cap', 'cane']),
    dict(role='Elderly woman', base='AvatarSample_A', scale=0.96,
         recolour={'Hair': ('a2a2aa', 'f4f4f8'), 'Tops': ('4a3a5a', 'c8b8dc'), 'Bottoms': ('2a2230', '5a4a62')},
         paint={}, extras=['glasses', 'handbag']),
    dict(role='Child', base='Vivi', scale=0.92, recolour={}, paint={}, extras=['backpack']),
    dict(role='Student', base='Sendagaya_Shibu', scale=1.0, recolour={}, paint={}, extras=['school_bag']),
    dict(role='Jogger', base='HairSample_Male', scale=1.0,
         recolour={'Tops': ('5a0e10', 'e8484a'), 'Bottoms': ('0e1220', '343c52'), 'Hair': ('3a2214', '9a6a3e')},
         paint={'Tops': [('arm_stripe', 'f4f4f4', 0.012), ('cuffs', 'f4f4f4')], 'Bottoms': [('leg_stripe', 'f4f4f4', 0.012)]},
         extras=['headband']),
    dict(role='Shop clerk', base='HairSample_Female', scale=1.0,
         recolour={'Tops': ('3a4a5a', 'eef2f6'), 'Hair': ('3a2416', 'a06a3c')},
         paint={'Tops': [('apron', '3e7a56')]}, extras=['name_tag']),
    dict(role='Skater', base='AvatarSample_B', scale=1.0, recolour={}, paint={}, extras=[]),
]

# ── helpers ──────────────────────────────────────────────────────────────────
def import_base(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, name + '.glb'))
    new = [o for o in bpy.data.objects if o not in before]
    junk = [o for o in new if o.type == 'MESH' and o.name.startswith('Icosphere')]
    new = [o for o in new if o not in junk]
    for o in junk:
        bpy.data.objects.remove(o, do_unlink=True)
    return next(o for o in new if o.type == 'ARMATURE'), [o for o in new if o.type == 'MESH']

def take_garments(arm, meshes, donor, keys):
    """swap garments in from another VRoid model with the same skeleton: the donor body's faces for those materials, bound to
    this armature, replace this body's faces for the same garments"""
    body = next(o for o in meshes if o.name.startswith('Body'))
    darm, dmeshes = import_base(donor)
    dbody = next(o for o in dmeshes if o.name.startswith('Body'))
    for ob, keep in ((body, False), (dbody, True)):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        idx = {i for i, m in enumerate(ob.data.materials) if m and any(k in m.name for k in keys)}
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.material_index in idx) != keep], context='FACES')
        bm.to_mesh(ob.data)
        bm.free()
    mw = dbody.matrix_world.copy()
    dbody.parent = arm
    dbody.matrix_world = mw
    for mod in dbody.modifiers:
        if mod.type == 'ARMATURE':
            mod.object = arm
    dbody.name = 'Garments_' + donor
    for o in dmeshes + [darm]:
        if o is not dbody:
            bpy.data.objects.remove(o, do_unlink=True)
    meshes.append(dbody)

def landmarks(arm):
    L = {}
    for k, b in (('hips', 'J_Bip_C_Hips'), ('spine', 'J_Bip_C_Spine'), ('chest', 'J_Bip_C_Chest'), ('upper', 'J_Bip_C_UpperChest'),
                 ('neck', 'J_Bip_C_Neck'), ('head', 'J_Bip_C_Head'), ('shL', 'J_Bip_L_UpperArm'), ('shR', 'J_Bip_R_UpperArm'),
                 ('elbR', 'J_Bip_R_LowerArm'), ('handR', 'J_Bip_R_Hand'), ('legL', 'J_Bip_L_UpperLeg'), ('kneeL', 'J_Bip_L_LowerLeg')):
        bb = arm.data.bones.get(b)
        if bb:
            L[k] = arm.matrix_world @ bb.head_local
    return L

def mat_with_texture(mat):
    if not mat or not mat.node_tree:
        return None
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image and n.image.size[0] > 0:
            return n
    return None

def bake_maps(obj, slot, res):
    """per texel of material `slot`: rest-pose world position and normal (Cycles emission bakes), and which texels are used"""
    me = obj.data.copy()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != slot], context='FACES')
    for f in bm.faces:
        f.material_index = 0
    bm.to_mesh(me)
    bm.free()
    tmp = bpy.data.objects.new('bake_tmp', me)
    bpy.context.collection.objects.link(tmp)
    tmp.matrix_world = obj.matrix_world.copy()
    if me.uv_layers:
        me.uv_layers.active = me.uv_layers[0]
    m = bpy.data.materials.new('bake_mat')
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    mul = nt.nodes.new('ShaderNodeVectorMath')
    mul.operation = 'MULTIPLY_ADD'
    em = nt.nodes.new('ShaderNodeEmission')
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    img_node = nt.nodes.new('ShaderNodeTexImage')
    nt.links.new(mul.outputs[0], em.inputs[0])
    nt.links.new(em.outputs[0], out.inputs[0])
    me.materials.clear()
    me.materials.append(m)
    for o in list(bpy.context.view_layer.objects):
        if o is not None:
            o.select_set(False)
    tmp.select_set(True)
    bpy.context.view_layer.objects.active = tmp
    res_maps = {}
    for kind, scale in (('Position', 0.25), ('Normal', 0.5)):
        img = bpy.data.images.new('bake_' + kind, res[0], res[1], alpha=True, float_buffer=True)
        img.pixels = np.zeros(res[0] * res[1] * 4, dtype=np.float32)
        img_node.image = img
        nt.nodes.active = img_node
        for l in list(nt.links):
            if l.to_node == mul and l.to_socket == mul.inputs[0]:
                nt.links.remove(l)
        nt.links.new(geo.outputs[kind], mul.inputs[0])
        mul.inputs[1].default_value = (scale, scale, scale)
        mul.inputs[2].default_value = (0.5, 0.5, 0.5)
        bpy.ops.object.bake(type='EMIT', margin=3)
        px = np.array(img.pixels[:], dtype=np.float32).reshape(res[1], res[0], 4)
        res_maps[kind] = ((px[..., :3] - 0.5) / scale, px[..., 3] > 0.5)
        bpy.data.images.remove(img)
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.meshes.remove(me)
    bpy.data.materials.remove(m)
    P, mask = res_maps['Position']
    N, _ = res_maps['Normal']
    return P, N, mask

def paint_garment(obj, slot, mat, recol, ops, L):
    node = mat_with_texture(mat)
    if node is None:
        return 'no texture'
    img = node.image.copy()
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    lum = px[..., 0] * 0.299 + px[..., 1] * 0.587 + px[..., 2] * 0.114
    if recol:
        lo = np.percentile(lum, 1)
        hi = np.percentile(lum, 99.5)
        t = np.clip((lum - lo) / max(hi - lo, 1e-3), 0, 1)[..., None]
        d, l = hexc(recol[0]), hexc(recol[1])
        px[..., :3] = d * (1 - t) + l * t
    if ops:
        P, N, used = bake_maps(obj, slot, (w, h))
        ref = np.median(lum[used]) if used.any() else 0.5
        shade = np.clip(lum / max(ref, 1e-3), 0.55, 1.3)[..., None]
        x, y, z = P[..., 0], P[..., 1], P[..., 2]
        nx, ny, nz = N[..., 0], N[..., 1], N[..., 2]
        neck = L['neck'].z
        front = (ny > 0.25) & used
        arms_out = np.abs(x) > abs(L['shR'].x) + 0.04
        torso = used & ~arms_out & (z > L['hips'].z - 0.25)
        def put(region, colour, keep_shade=True):
            c = hexc(colour)
            px[region, :3] = (c * shade[region]) if keep_shade else c
        for op in ops:
            k = op[0]
            if k == 'vneck':                       # a V of shirt under the jacket, with a collar line
                depth, half = op[2], op[3]
                zb = neck - depth
                wv = half * np.clip((z - zb) / max(neck + 0.02 - zb, 1e-3), 0, 1)
                put(front & torso & (z > zb) & (np.abs(x) < wv), op[1])
                put(front & torso & (z > zb) & (np.abs(np.abs(x) - wv) < 0.004) & (z > neck - 0.05), '808a96', False)
            elif k == 'tie':
                zb = neck - op[2]
                tw = np.where(z > neck - 0.025, 0.02, 0.012 + 0.006 * np.clip((neck - 0.025 - z) / op[2], 0, 1))
                put(front & torso & (z > zb - 0.1) & (z < neck + 0.01) & (np.abs(x) < tw), op[1])
            elif k == 'lapels':                    # darker bands along the opening
                zb = neck - op[2]
                wv = op[3] * np.clip((z - zb) / max(neck + 0.02 - zb, 1e-3), 0, 1)
                d = np.abs(x) - wv
                put(front & torso & (z > zb - 0.02) & (d > 0) & (d < 0.028), op[1])
            elif k == 'buttons':                   # a line of round buttons down the front
                n = op[2]
                top = neck - (0.2 if n <= 2 else 0.08)
                for i in range(n):
                    bz = top - i * (0.075 if n > 2 else 0.07)
                    put(front & torso & ((x / 0.009) ** 2 + ((z - bz) / 0.009) ** 2 < 1), op[1], False)
            elif k == 'pockets':                   # two pocket outlines low on the front (or breast pockets on a uniform)
                for sx in (-1, 1):
                    for (cz, hw, hh) in ((L['upper'].z + 0.02, 0.045, 0.035), (L['spine'].z - 0.04, 0.06, 0.03)):
                        cx = 0.075 * sx
                        inside = (np.abs(x - cx) < hw) & (np.abs(z - cz) < hh)
                        edge = inside & ((np.abs(np.abs(x - cx) - hw) < 0.005) | (np.abs(np.abs(z - cz) - hh) < 0.005) | (np.abs(z - (cz + hh * 0.45)) < 0.004))
                        put(front & torso & edge, op[1])
            elif k == 'epaulettes':                # straps on top of the shoulders
                put(used & (nz > 0.55) & (np.abs(np.abs(x) - (abs(L['shR'].x) + 0.06)) < 0.05) & (np.abs(y - L['shR'].y) < 0.022), op[1])
            elif k == 'cuffs':
                put(used & arms_out & (np.abs(x) > abs(L['handR'].x) - 0.07), op[1])
            elif k == 'arm_stripe':                # a stripe along the top of each sleeve (arms are straight out in the rest pose)
                put(used & arms_out & (nz > 0.6) & (np.abs(y - L['shR'].y) < op[2]), op[1])
            elif k == 'leg_stripe':                # a stripe down the outside of each leg
                lx = abs(L['legL'].x)
                put(used & (z < L['hips'].z) & (nx * np.sign(x) > 0.72) & (np.abs(y - L['kneeL'].y) < op[2]) & (np.abs(x) > lx * 0.8), op[1])
            elif k == 'apron':                     # a bib apron down the front with straps over the shoulders
                bib = front & (np.abs(x) < 0.1) & (z > L['spine'].z - 0.05) & (z < L['upper'].z + 0.06)
                skirt = front & (np.abs(x) < 0.16) & (z < L['spine'].z - 0.05) & (z > L['hips'].z - 0.38)
                strap = used & (np.abs(np.abs(x) - 0.08) < 0.016) & (z > L['upper'].z) & ~arms_out
                put(bib | skirt | strap, op[1])
                put(front & (np.abs(x) < 0.07) & (np.abs(z - (L['spine'].z - 0.18)) < 0.04) & ((np.abs(np.abs(x) - 0.07) < 0.004) | (np.abs(np.abs(z - (L['spine'].z - 0.18)) - 0.04) < 0.004)), '2a5a3e')
    img.pixels = px.ravel()
    img.pack()
    node.image = img
    return 'ok'

def solid_mat(name, colour, rough=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*hexc(colour), 1)
    b.inputs['Roughness'].default_value = rough
    return m

def mesh_obj(name, bm, mats, mat_of=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
        if mat_of:
            p.material_index = mat_of(p)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob

def to_bone(ob, arm, bone):
    """parent rigidly to a bone in its CURRENT pose (so hand-held things can be placed with the arms down)"""
    bpy.context.view_layer.update()
    pb = arm.pose.bones[bone]
    M = arm.matrix_world @ pb.matrix @ Matrix.Translation((0, pb.bone.length, 0))
    ob.parent = arm
    ob.parent_type = 'BONE'
    ob.parent_bone = bone
    ob.matrix_parent_inverse = M.inverted()

def box(bm, c, size, bevel=0.0, rot=None):
    m = Matrix.Translation(c) @ (rot.to_4x4() if rot else Matrix()) @ Matrix.Diagonal((*size, 1))
    r = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=r['verts'] + [e for e in bm.edges if all(v in r['verts'] for v in e.verts)], offset=bevel, segments=2, affect='EDGES')
    return r

def cyl(bm, a, b, r1, r2=None, segs=16):
    d = b - a
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r1 if r2 is None else r2, depth=d.length,
                          matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())

def surface_point(obj, target, direction):
    """the mesh vertex nearest to `target` whose normal faces `direction`"""
    best, bd = None, 1e9
    mw = obj.matrix_world
    nm = mw.to_3x3()
    for v in obj.data.vertices:
        p = mw @ v.co
        n = (nm @ v.normal).normalized()
        if n.dot(direction) < 0.4:
            continue
        d = (p - target).length
        if d < bd:
            best, bd = (p, n), d
    return best

def waist_ellipse(body, z, band=0.012):
    mw = body.matrix_world
    xs, ys = [], []
    for v in body.data.vertices:
        p = mw @ v.co
        if abs(p.z - z) < band and abs(p.x) < 0.25:
            xs.append(p.x)
            ys.append(p.y)
    return (max(xs) - min(xs)) / 2, (max(ys) - min(ys)) / 2, (max(ys) + min(ys)) / 2

def hand_frame(arm, side='R'):
    """world position and 'down' direction for something held in the hand, in the current (arms-down) pose"""
    bpy.context.view_layer.update()
    pb = arm.pose.bones['J_Bip_%s_Hand' % side]
    M = arm.matrix_world @ pb.matrix
    p = M @ Vector((0, 0.06, 0))
    return p

# ── accessories ──────────────────────────────────────────────────────────────
def acc_police_cap(arm, meshes, L):
    bm = bmesh.new()
    c = L['head'] + Vector((0, 0.006, 0.142))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=0.112, radius2=0.136, depth=0.075, matrix=Matrix.Translation(c))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=0.116, radius2=0.116, depth=0.03, matrix=Matrix.Translation(c + Vector((0, 0, -0.035))))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.1, radius2=0.1, depth=0.008,
                          matrix=Matrix.Translation(c + Vector((0, 0.085, -0.05))) @ Matrix.Rotation(math.radians(-18), 4, 'X') @ Matrix.Diagonal((1.0, 0.6, 1.0, 1.0)))
    badge = c + Vector((0, 0.124, 0.006))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=0.022, radius2=0.022, depth=0.006,
                          matrix=Matrix.Translation(badge) @ Matrix.Rotation(math.radians(-80), 4, 'X'))
    ob = mesh_obj('police_cap', bm, [solid_mat('cap_navy', '0c1630'), solid_mat('gold', 'd8a83a', 0.3)], lambda p: 1 if (p.center - badge).length < 0.026 else 0)
    to_bone(ob, arm, 'J_Bip_C_Head')

def acc_duty_belt(arm, meshes, L):
    body = next(o for o in meshes if o.name.startswith('Body'))
    z = L['hips'].z + 0.02
    a, b, cy = waist_ellipse(body, z)
    bm = bmesh.new()
    n = 40
    pts = [Vector((math.cos(2 * math.pi * i / n) * (a + 0.012), cy + math.sin(2 * math.pi * i / n) * (b + 0.012), z)) for i in range(n + 1)]
    for i in range(n):
        cyl(bm, pts[i], pts[i + 1], 0.021, segs=8)
    box(bm, Vector((0, cy + b + 0.018, z)), (0.05, 0.012, 0.04))                               # buckle
    box(bm, Vector((a + 0.025, cy + 0.01, z - 0.06)), (0.04, 0.07, 0.15), 0.008)              # holster, right hip
    for sx, sy in ((-1, 0.6), (-1, -0.3), (1, -0.6)):                                         # pouches
        box(bm, Vector((sx * (a + 0.02) * 0.92, cy + sy * b, z - 0.01)), (0.035, 0.045, 0.06), 0.006)
    buckle = Vector((0, cy + b + 0.018, z))
    ob = mesh_obj('duty_belt', bm, [solid_mat('belt', '141416'), solid_mat('buckle', 'c8c8cc', 0.25)], lambda p: 1 if (p.center - buckle).length < 0.03 else 0)
    to_bone(ob, arm, 'J_Bip_C_Hips')

def acc_badge(arm, meshes, L):
    body = next(o for o in meshes if o.name.startswith('Body'))
    sp = surface_point(body, Vector((-0.07, 0.3, L['upper'].z + 0.03)), Vector((0, 1, 0)))
    if not sp:
        return
    p, n = sp
    bm = bmesh.new()
    rot = n.to_track_quat('Z', 'Y').to_matrix()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.026, radius2=0.022, depth=0.006,
                          matrix=Matrix.Translation(p + n * 0.006) @ rot.to_4x4() @ Matrix.Diagonal((0.85, 1.0, 1.0, 1.0)))
    ob = mesh_obj('badge', bm, [solid_mat('badge_gold', 'e0b040', 0.25)])
    to_bone(ob, arm, 'J_Bip_C_UpperChest')

def acc_radio(arm, meshes, L):
    body = next(o for o in meshes if o.name.startswith('Body'))
    sp = surface_point(body, Vector((0.1, 0.3, L['upper'].z + 0.07)), Vector((0, 1, 0)))
    if not sp:
        return
    p, n = sp
    bm = bmesh.new()
    box(bm, p + n * 0.02, (0.04, 0.025, 0.07), 0.006)
    cyl(bm, p + n * 0.02 + Vector((0.012, 0, 0.035)), p + n * 0.02 + Vector((0.012, 0, 0.09)), 0.004)
    ob = mesh_obj('radio', bm, [solid_mat('radio', '1a1a1c')])
    to_bone(ob, arm, 'J_Bip_C_UpperChest')

def acc_briefcase(arm, meshes, L):
    p = hand_frame(arm, 'R')
    bm = bmesh.new()
    top = p + Vector((0, 0, -0.035))
    box(bm, top + Vector((0, 0, -0.14)), (0.36, 0.08, 0.25), 0.01)
    for sx in (-1, 1):                                                                       # handle
        cyl(bm, top + Vector((0.05 * sx, 0, 0.0)), top + Vector((0.05 * sx, 0, 0.04)), 0.008, segs=8)
    cyl(bm, top + Vector((-0.055, 0, 0.04)), top + Vector((0.055, 0, 0.04)), 0.009, segs=8)
    top = top + Vector((0, -0.012, 0.02))
    for sx in (-1, 1):                                                                       # clasps
        box(bm, top + Vector((0.12 * sx, 0.052, -0.04)), (0.03, 0.006, 0.02))
    ob = mesh_obj('briefcase', bm, [solid_mat('leather', '3a2416', 0.45), solid_mat('brass', 'c8a050', 0.3)],
                  lambda pl: 1 if pl.center.y - top.y > 0.05 and abs(pl.center.z - (top.z - 0.04)) < 0.015 else 0)
    to_bone(ob, arm, 'J_Bip_R_Hand')

def acc_cane(arm, meshes, L):
    p = hand_frame(arm, 'R')
    bm = bmesh.new()
    cyl(bm, p + Vector((0, 0.02, 0.0)), Vector((p.x + 0.05, p.y + 0.12, 0.0)), 0.011, segs=10)
    cyl(bm, p + Vector((-0.06, 0.02, 0.02)), p + Vector((0.02, 0.02, 0.02)), 0.012, segs=10)
    ob = mesh_obj('cane', bm, [solid_mat('cane', '5a3a22', 0.5)])
    to_bone(ob, arm, 'J_Bip_R_Hand')

def acc_handbag(arm, meshes, L):
    p = hand_frame(arm, 'L')
    bm = bmesh.new()
    box(bm, p + Vector((0, 0.0, -0.16)), (0.22, 0.08, 0.16), 0.02)
    cyl(bm, p + Vector((-0.06, 0, -0.08)), p + Vector((-0.02, 0, 0.0)), 0.006, segs=6)
    cyl(bm, p + Vector((0.06, 0, -0.08)), p + Vector((0.02, 0, 0.0)), 0.006, segs=6)
    ob = mesh_obj('handbag', bm, [solid_mat('bag', '6a2a3a', 0.45)])
    to_bone(ob, arm, 'J_Bip_L_Hand')

def acc_school_bag(arm, meshes, L):
    p = hand_frame(arm, 'R')
    bm = bmesh.new()
    box(bm, p + Vector((0, 0, -0.17)), (0.34, 0.09, 0.24), 0.012)
    cyl(bm, p + Vector((-0.05, 0, -0.05)), p + Vector((0.05, 0, -0.05)), 0.008, segs=6)
    ob = mesh_obj('school_bag', bm, [solid_mat('schoolbag', '1a1e2a', 0.5)])
    to_bone(ob, arm, 'J_Bip_R_Hand')

def acc_backpack(arm, meshes, L):
    body = next(o for o in meshes if o.name.startswith('Body'))
    sp = surface_point(body, Vector((0, -0.3, L['chest'].z)), Vector((0, -1, 0)))
    if not sp:
        return
    p, n = sp
    bm = bmesh.new()
    c = p + Vector((0, -0.08, -0.02))
    box(bm, c, (0.24, 0.14, 0.27), 0.03)
    box(bm, c + Vector((0, 0.02, 0.1)), (0.25, 0.15, 0.08), 0.02)                            # the flap
    for sx in (-1, 1):
        cyl(bm, c + Vector((0.07 * sx, 0.06, 0.12)), Vector((0.08 * sx, p.y + 0.16, L['upper'].z + 0.06)), 0.01, segs=6)
    ob = mesh_obj('backpack', bm, [solid_mat('randoseru', 'c42a2a', 0.35)])
    to_bone(ob, arm, 'J_Bip_C_Chest')

def acc_glasses(arm, meshes, L):
    face = next((o for o in meshes if o.name.startswith('Face')), None)
    if not face:
        return
    me = face.data
    iris = [i for i, m in enumerate(me.materials) if m and 'EyeIris' in m.name]
    pts = {}
    for pl in me.polygons:
        if pl.material_index in iris:
            c = face.matrix_world @ pl.center
            pts.setdefault('L' if c.x > 0 else 'R', []).append(c)
    if len(pts) < 2:
        return
    eyes = {k: sum(v, Vector()) / len(v) for k, v in pts.items()}
    front = max(e.y for e in eyes.values()) + 0.03
    bm = bmesh.new()
    for k, e in eyes.items():
        ctr = Vector((e.x, front, e.z))
        n = 14
        ring = [ctr + Vector((math.cos(2 * math.pi * i / n) * 0.026, 0, math.sin(2 * math.pi * i / n) * 0.021)) for i in range(n)]
        for i in range(n):
            cyl(bm, ring[i], ring[(i + 1) % n], 0.0028, segs=5)
        side = 1 if e.x > 0 else -1
        hinge = ctr + Vector((0.026 * side, 0, 0.004))
        cyl(bm, hinge, hinge + Vector((0.035 * side, -0.11, 0)), 0.0028, segs=5)
    l, r = eyes['L'], eyes['R']
    cyl(bm, Vector((l.x - 0.026 * math.copysign(1, l.x), front, l.z + 0.006)), Vector((r.x - 0.026 * math.copysign(1, r.x), front, r.z + 0.006)), 0.0028, segs=5)
    ob = mesh_obj('glasses', bm, [solid_mat('frames', '3a2614', 0.4)])
    to_bone(ob, arm, 'J_Bip_C_Head')

def acc_flat_cap(arm, meshes, L):
    hair = next((o for o in meshes if o.name.startswith('Hair')), None)
    top = max((hair.matrix_world @ v.co).z for v in hair.data.vertices) if hair else L['head'].z + 0.2
    bm = bmesh.new()
    c = Vector((0, 0.012, top - 0.085))
    r = bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=1.0,
                                  matrix=Matrix.Translation(c) @ Matrix.Diagonal((0.135, 0.15, 0.07, 1)))
    bmesh.ops.delete(bm, geom=[v for v in r['verts'] if v.co.z < c.z - 0.012], context='VERTS')
    bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.085, radius2=0.085, depth=0.008,
                          matrix=Matrix.Translation(c + Vector((0, 0.12, -0.006))) @ Matrix.Rotation(math.radians(-8), 4, 'X') @ Matrix.Diagonal((1.15, 0.55, 1, 1)))
    ob = mesh_obj('flat_cap', bm, [solid_mat('tweed', '6a5a48', 0.8)])
    to_bone(ob, arm, 'J_Bip_C_Head')

def acc_headband(arm, meshes, L):
    face = next((o for o in meshes if o.name.startswith('Face')), None)
    z = L['head'].z + 0.115
    bm = bmesh.new()
    n = 32
    pts = [Vector((math.cos(2 * math.pi * i / n) * 0.098, 0.012 + math.sin(2 * math.pi * i / n) * 0.112, z)) for i in range(n + 1)]
    for i in range(n):
        cyl(bm, pts[i], pts[i + 1], 0.016, segs=4)
    ob = mesh_obj('headband', bm, [solid_mat('band', 'f4f4f4', 0.8)])
    to_bone(ob, arm, 'J_Bip_C_Head')

def acc_name_tag(arm, meshes, L):
    body = next(o for o in meshes if o.name.startswith('Body'))
    sp = surface_point(body, Vector((-0.08, 0.3, L['upper'].z + 0.01)), Vector((0, 1, 0)))
    if not sp:
        return
    p, n = sp
    bm = bmesh.new()
    box(bm, p + n * 0.03, (0.06, 0.004, 0.022), 0.0, n.to_track_quat('Y', 'Z').to_matrix())
    ob = mesh_obj('name_tag', bm, [solid_mat('tag', 'f8f8f8', 0.4)])
    to_bone(ob, arm, 'J_Bip_C_UpperChest')

ACCESSORIES = {k[4:]: v for k, v in globals().items() if k.startswith('acc_')}

def arms_down(arm, deg=72):
    for side, s in (('L', 1), ('R', -1)):
        pb = arm.pose.bones.get('J_Bip_%s_UpperArm' % side)
        if pb:
            rest = pb.bone.matrix_local.to_3x3().inverted()
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = Quaternion(rest @ Vector((0, 1, 0)), s * math.radians(-deg))
    bpy.context.view_layer.update()

# ── build ────────────────────────────────────────────────────────────────────
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.samples = 1
sc.cycles.device = 'CPU'
built = []
for i, R in enumerate(ROLES):
    arm, meshes = import_base(R['base'])
    arm.name = 'npc_' + R['role']
    if R.get('donor'):
        take_garments(arm, meshes, R['donor'][0], R['donor'][1])
    L = landmarks(arm)
    log = []
    for o in meshes:
        for si, slot in enumerate(o.material_slots):
            m = slot.material
            if m is None:
                continue
            rc = next((v for k, v in R['recolour'].items() if k in m.name), None)
            ops = next((v for k, v in R['paint'].items() if k in m.name), None)
            if (rc or ops) and any(pl.material_index == si for pl in o.data.polygons):
                m2 = m.copy()
                slot.material = m2
                log.append((m.name, paint_garment(o, si, m2, rc, ops, L)))
    arms_down(arm)
    for e in R['extras']:
        ACCESSORIES[e](arm, meshes, L)
    print('ROLE', R['role'], log, R['extras'])
    built.append((arm, R))

if EXPORT:
    for arm, R in built:
        for o in list(bpy.context.view_layer.objects):
            if o is not None:
                o.select_set(False)
        arm.select_set(True)
        for ch in arm.children_recursive:
            ch.select_set(True)
        bpy.context.view_layer.objects.active = arm
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'npc_' + R['role'].lower().replace(' ', '_').replace('(', '').replace(')', '') + '.glb'),
                                  export_format='GLB', use_selection=True, export_skins=True, export_animations=False)

# lineup and close-ups
for i, (arm, R) in enumerate(built):
    arm.scale = (R['scale'],) * 3
    arm.location.x = (i - (len(built) - 1) / 2) * 1.0
    t = bpy.data.objects.new('label' + R['role'], bpy.data.curves.new('label' + R['role'], 'FONT'))
    t.data.body = R['role']
    t.data.size = 0.1
    t.data.align_x = 'CENTER'
    t.location = (arm.location.x, 0.3, -0.12)
    t.rotation_euler = (math.radians(90), 0, math.radians(180))
    bpy.context.collection.objects.link(t)
sc.render.engine = 'BLENDER_EEVEE'
sc.view_settings.view_transform = 'Standard'
world = bpy.data.worlds.new('w')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.42, 0.58, 0.85, 1)
sc.world = world
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 2.5
sun.rotation_euler = (math.radians(55), 0, math.radians(200))
bpy.context.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
bpy.context.collection.objects.link(cam)
sc.camera = cam
def shot(path, loc, tgt, lens, w, h):
    cam.location = loc
    cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
shot(os.path.join(OUT, 'outfits_lineup.png'), (0, 12.0, 0.85), (0, 0, 0.72), 40, 2800, 1000)
for arm, R in built:
    x = arm.location.x
    shot(os.path.join(OUT, 'outfit_' + R['role'].replace(' ', '_') + '.png'), (x + 1.3, 2.6, 1.1), (x, 0, 0.85), 50, 700, 1000)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'outfits.blend'))
print('done')
