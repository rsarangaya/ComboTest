# Town NPCs reskinned from the VRoid sample models: each role is a base model plus colour changes (a gradient map over a texture keeps
# its shading and fabric detail and swaps the colours) and small accessories (a police cap). Renders a labelled lineup for review.
#   blender --background --python tools/blender/make_npcs.py -- <vrm_dir> <out_dir>
import bpy, sys, os, math
import numpy as np
from mathutils import Vector, Quaternion, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = argv[0], argv[1]
os.makedirs(OUT, exist_ok=True)

def hexc(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])

def lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

# role: base model, recolours {material keyword: (dark, light)}, extras, height scale
ROLES = [
    ('Police officer', 'AvatarSample_C', {'Tops': ('0e1a33', '3a5590'), 'Bottoms': ('0b1222', '2a3550')}, ['police_cap'], 1.0),
    ('Police officer (f)', 'Sendagaya_Shibu', {'Tops': ('0e1a33', 'c8d8f0'), 'Bottoms': ('0b1222', '2e3c5e')}, ['police_cap'], 1.03),
    ('Child', 'Vivi', {}, [], 0.92),
    ('Elderly man', 'HairSample_Male', {'Hair': ('9c9ca4', 'f2f2f6'), 'Tops': ('4a3424', 'b89a72'), 'Bottoms': ('2a2622', '6a6258')}, ['glasses'], 0.97),
    ('Elderly woman', 'AvatarSample_A', {'Hair': ('a2a2aa', 'f4f4f8'), 'Tops': ('4a3a5a', 'c8b8dc'), 'Bottoms': ('2a2230', '5a4a62')}, ['glasses'], 0.96),
    ('Office worker', 'AvatarSample_C', {'Tops': ('16181e', '5a5e6a'), 'Bottoms': ('121418', '3a3e48'), 'Hair': ('2a1c14', '6a4a34')}, [], 1.0),
    ('Student', 'Sendagaya_Shibu', {}, [], 1.0),
    ('Jogger', 'HairSample_Male', {'Tops': ('5a1010', 'e8504a'), 'Bottoms': ('10141e', '3a4256'), 'Hair': ('3a2214', '9a6a3e')}, [], 1.0),
    ('Shop clerk', 'HairSample_Female', {'Tops': ('2a4a3a', 'cfe8d8'), 'Hair': ('3a2416', 'a06a3c')}, [], 1.0),
    ('Skater', 'AvatarSample_B', {}, [], 1.0),
]

def recolour(mat, dark, light):
    """gradient-map every texture of a material: its brightness picks a colour between dark and light"""
    if not mat.node_tree:
        return 0
    n = 0
    for node in mat.node_tree.nodes:
        if node.type == 'TEX_IMAGE' and node.image and node.image.size[0] > 0:
            img = node.image.copy()                       # do not touch the shared original
            px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
            lum = px[:, 0] * 0.299 + px[:, 1] * 0.587 + px[:, 2] * 0.114
            lo = (lum.min() + np.percentile(lum, 2)) * 0.5
            hi = np.percentile(lum, 99.5)
            t = np.clip((lum - lo) / max(hi - lo, 1e-3), 0, 1)[:, None]
            d, l = lin(hexc(dark)), lin(hexc(light))
            px[:, :3] = d * (1 - t) + l * t
            img.pixels = px.ravel()
            img.pack()
            node.image = img
            n += 1
    return n

def police_cap(arm, head_bone):
    """a peaked police cap with a gold badge, parented to the head bone"""
    hb = arm.data.bones[head_bone]
    top = arm.matrix_world @ hb.head_local
    import bmesh
    bm = bmesh.new()
    c = Vector((0, 0.006, 0.142))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=0.112, radius2=0.136, depth=0.075, matrix=Matrix.Translation(c))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=0.116, radius2=0.116, depth=0.03, matrix=Matrix.Translation(c + Vector((0, 0, -0.035))))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.1, radius2=0.1, depth=0.008,
                          matrix=Matrix.Translation(c + Vector((0, 0.085, -0.05))) @ Matrix.Rotation(math.radians(-18), 4, 'X') @ Matrix.Diagonal((1.0, 0.6, 1.0, 1.0)))
    cap_faces = len(bm.faces)
    bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=0.022, radius2=0.022, depth=0.006,
                          matrix=Matrix.Translation(c + Vector((0, 0.124, 0.006))) @ Matrix.Rotation(math.radians(-80), 4, 'X'))
    me = bpy.data.meshes.new('police_cap')
    bm.to_mesh(me)
    bm.free()
    navy = bpy.data.materials.new('cap_navy')
    navy.use_nodes = True
    navy.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.02, 0.035, 0.09, 1)
    gold = bpy.data.materials.new('cap_badge')
    gold.use_nodes = True
    gold.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.85, 0.6, 0.15, 1)
    me.materials.append(navy)
    me.materials.append(gold)
    badge = c + Vector((0, 0.124, 0.006))
    for p in me.polygons:
        p.material_index = 1 if (p.center - badge).length < 0.026 else 0      # the crest is gold, the rest navy
        p.use_smooth = True
    ob = bpy.data.objects.new('police_cap', me)
    bpy.context.collection.objects.link(ob)
    ob.location = top
    bpy.context.view_layer.update()
    M = arm.matrix_world @ hb.matrix_local @ Matrix.Translation((0, hb.length, 0))
    mw = ob.matrix_world.copy()
    ob.parent = arm
    ob.parent_type = 'BONE'
    ob.parent_bone = head_bone
    ob.matrix_parent_inverse = M.inverted()
    return ob

def glasses(arm, face):
    """thin round glasses in front of the eyes (found from the iris material), parented to the head bone"""
    import bmesh
    me = face.data
    iris = [i for i, m in enumerate(me.materials) if m and 'EyeIris' in m.name]
    pts = {}
    for p in me.polygons:
        if p.material_index in iris:
            c = face.matrix_world @ p.center
            pts.setdefault('L' if c.x > 0 else 'R', []).append(c)
    if len(pts) < 2:
        return None
    eyes = {k: sum(v, Vector()) / len(v) for k, v in pts.items()}
    front = max(e.y for e in eyes.values()) + 0.03
    bm = bmesh.new()
    def bar(a, b, r=0.0028):
        d = b - a
        bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=r, radius2=r, depth=d.length,
                              matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
    for k, e in eyes.items():
        ctr = Vector((e.x, front, e.z))
        n = 14
        ring = [ctr + Vector((math.cos(2 * math.pi * i / n) * 0.026, 0, math.sin(2 * math.pi * i / n) * 0.021)) for i in range(n)]
        for i in range(n):
            bar(ring[i], ring[(i + 1) % n])
        side = 1 if e.x > 0 else -1
        hinge = ctr + Vector((0.026 * side, 0, 0.004))
        bar(hinge, hinge + Vector((0.035 * side, -0.11, 0.0)))
    l, r = eyes['L'], eyes['R']
    bar(Vector((l.x - 0.026 * (1 if l.x > 0 else -1), front, l.z + 0.006)), Vector((r.x - 0.026 * (1 if r.x > 0 else -1), front, r.z + 0.006)))
    me2 = bpy.data.meshes.new('glasses')
    bm.to_mesh(me2)
    bm.free()
    mat = bpy.data.materials.new('glasses_frame')
    mat.use_nodes = True
    mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.25, 0.16, 0.08, 1)
    me2.materials.append(mat)
    ob = bpy.data.objects.new('glasses', me2)
    bpy.context.collection.objects.link(ob)
    hb = arm.data.bones['J_Bip_C_Head']
    M = arm.matrix_world @ hb.matrix_local @ Matrix.Translation((0, hb.length, 0))
    ob.parent = arm
    ob.parent_type = 'BONE'
    ob.parent_bone = 'J_Bip_C_Head'
    ob.matrix_parent_inverse = M.inverted()
    return ob

def arms_down(arm):
    for side, s in (('L', 1), ('R', -1)):
        pb = arm.pose.bones.get('J_Bip_%s_UpperArm' % side)
        if pb:
            rest = pb.bone.matrix_local.to_3x3().inverted()
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = Quaternion(rest @ Vector((0, 1, 0)), s * math.radians(-72))

bpy.ops.wm.read_factory_settings(use_empty=True)
for i, (role, base, recol, extras, scale) in enumerate(ROLES):
    glb = os.path.join(SRC, base + '.glb')
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=glb)
    new = [o for o in bpy.data.objects if o not in before]
    junk = [o for o in new if o.type == 'MESH' and o.name.startswith('Icosphere')]
    new = [o for o in new if o not in junk]
    for o in junk:
        bpy.data.objects.remove(o, do_unlink=True)
    arm = next(o for o in new if o.type == 'ARMATURE')
    arm.name = 'npc_' + role
    done = []
    for o in new:
        if o.type != 'MESH':
            continue
        for slot in o.material_slots:
            m = slot.material
            if m is None:
                continue
            for key, (d, l) in recol.items():
                if key in m.name:
                    m2 = m.copy()
                    slot.material = m2
                    done.append((m.name, recolour(m2, d, l)))
    for e in extras:
        if e == 'police_cap':
            police_cap(arm, 'J_Bip_C_Head')
        if e == 'glasses':
            glasses(arm, next(o for o in new if o.type == 'MESH' and o.name.startswith('Face')))
    print('ROLE', role, '<-', base, done)
    arms_down(arm)
    arm.scale = (scale,) * 3
    arm.location.x = (i - (len(ROLES) - 1) / 2) * 1.0
    t = bpy.data.objects.new('label' + role, bpy.data.curves.new('label' + role, 'FONT'))
    t.data.body = role
    t.data.size = 0.1
    t.data.align_x = 'CENTER'
    t.location = (arm.location.x, 0.3, -0.12)
    t.rotation_euler = (math.radians(90), 0, math.radians(180))
    bpy.context.collection.objects.link(t)

sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 2800
sc.render.resolution_y = 1000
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
cam.data.lens = 40
cam.location = (0, 12.0, 0.85)
cam.rotation_euler = (Vector((0, 0, 0.72)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = os.path.join(OUT, 'npcs_front.png')
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'npcs.blend'))
print('done')
