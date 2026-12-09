# The player: AvatarSample_C's skeleton, face and hair, wearing HairSample_Male's body and clothes (white hoodie, black trousers, shoes).
# Both are VRoid models with the same bone names, so the clothed body is bound straight to AvatarSample_C's armature.
#   blender --background --python tools/blender/make_player.py -- <vrm_dir> <out_dir>
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import vroid_export
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = argv[0], argv[1]
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

def imp(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, name + '.glb'))
    return [o for o in bpy.data.objects if o not in before]

c = imp('AvatarSample_C')
m = imp('HairSample_Male')
arm = next(o for o in c if o.type == 'ARMATURE')
body_c = next(o for o in c if o.type == 'MESH' and o.name.startswith('Body'))
body_m = next(o for o in m if o.type == 'MESH' and o.name.startswith('Body'))
# swap the bodies
bpy.data.objects.remove(body_c, do_unlink=True)
mw = body_m.matrix_world.copy()
body_m.parent = arm
body_m.matrix_world = mw
for mod in body_m.modifiers:
    if mod.type == 'ARMATURE':
        mod.object = arm
missing = [g.name for g in body_m.vertex_groups if g.name not in arm.data.bones]
print('groups without a bone in the new skeleton:', missing)
# the hood and its strings hang off bones only HairSample_Male has: give their weights to the upper chest so they follow the body
target = body_m.vertex_groups.get('J_Bip_C_UpperChest') or body_m.vertex_groups.new(name='J_Bip_C_UpperChest')
gi = {g.index: g for g in body_m.vertex_groups if g.name in missing}
moved = 0
for v in body_m.data.vertices:
    w = sum(e.weight for e in v.groups if e.group in gi)
    if w > 0:
        target.add([v.index], w, 'ADD')
        moved += 1
for g in list(gi.values()):
    body_m.vertex_groups.remove(g)
print('hood vertices moved to the upper chest:', moved)
body_m.name = 'Body'
# drop the rest of HairSample_Male and the importer's helper sphere
for o in m:
    if o is not body_m and o.name in bpy.data.objects:
        bpy.data.objects.remove(o, do_unlink=True)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name.startswith('Icosphere'):
        bpy.data.objects.remove(o, do_unlink=True)

# preview renders
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 1500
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
# arms down for the preview: rotate the upper arms out of the T-pose
for side, s in (('L', 1), ('R', -1)):
    pb = arm.pose.bones.get('J_Bip_%s_UpperArm' % side)
    if pb:
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = (0, 0, 0)
        # rotate about the armature's forward axis, expressed in the bone's rest frame
        from mathutils import Quaternion
        rest = pb.bone.matrix_local.to_3x3().inverted()
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion(rest @ Vector((0, 1, 0)), s * math.radians(-72))
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
bpy.context.collection.objects.link(cam)
sc.camera = cam
cam.data.lens = 50
views = [('front', (0, 4.6, 0.95)), ('34', (3.2, 3.3, 1.1)), ('back', (0, -4.6, 0.95)), ('face', (0.0, 0.9, 1.5))]
for tag, loc in views:
    cam.location = loc
    tgt = Vector((0, 0, 1.45 if tag == 'face' else 0.85))
    cam.rotation_euler = (tgt - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(OUT, 'player_' + tag + '.png')
    bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'player.blend'))
if 'export' in argv:
    gl = argv[argv.index('export') + 1] if len(argv) > argv.index('export') + 1 else OUT
    print('player faces after slimming:', vroid_export.optimise(arm, blink=vroid_export.blink_index(os.path.join(SRC, 'AvatarSample_C.vrm'))))
    vroid_export.export(arm, os.path.join(gl, 'player.glb'))
print('done')
