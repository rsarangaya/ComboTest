# Imports VRoid sample models (.vrm is glTF) into Blender, prints their size, and renders a lineup to compare them.
#   blender --background --python tools/blender/preview_vrm.py -- <vrm_dir> <preview_png> name1 name2 ...
import bpy, sys, os, math, shutil
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT, NAMES = argv[0], argv[1], argv[2:]
bpy.ops.wm.read_factory_settings(use_empty=True)
xs = []
for i, n in enumerate(NAMES):
    glb = os.path.join(SRC, n + '.glb')
    if not os.path.exists(glb):
        shutil.copyfile(os.path.join(SRC, n + '.vrm'), glb)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=glb)
    new = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in new if o.parent is None]
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in new if o.type == 'MESH')
    imgs = {im.name: im.size[:] for im in bpy.data.images}
    arm = next((o for o in new if o.type == 'ARMATURE'), None)
    zs = [ (o.matrix_world @ Vector(c)).z for o in new if o.type == 'MESH' for c in o.bound_box]
    print('MODEL %s: %d objects, %d triangles, %d bones, height %.2f m' % (n, len(new), tris, len(arm.data.bones) if arm else 0, max(zs) - min(zs)))
    for r in roots:
        r.location.x += (i - (len(NAMES) - 1) / 2) * 1.05
    t = bpy.data.objects.new('label' + n, bpy.data.curves.new('label' + n, 'FONT'))
    t.data.body = n.replace('_', ' ')
    t.data.size = 0.11
    t.data.align_x = 'CENTER'
    t.location = ((i - (len(NAMES) - 1) / 2) * 1.05, 0.3, -0.12)
    t.rotation_euler = (math.radians(90), 0, math.radians(180))
    bpy.context.collection.objects.link(t)
print('IMAGES', len(bpy.data.images), sorted(set(tuple(s) for s in imgs.values())))
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 2600
sc.render.resolution_y = 900
sc.view_settings.view_transform = 'Standard'
world = bpy.data.worlds.new('w')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.42, 0.58, 0.85, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 1.0
sc.world = world
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 2.5
sun.rotation_euler = (math.radians(55), 0, math.radians(200))
bpy.context.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
bpy.context.collection.objects.link(cam)
sc.camera = cam
for tag, loc in (('front', (0, 11.5, 0.85)),):
    cam.location = loc
    cam.rotation_euler = (Vector((0, 0, 0.7)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 40
    sc.render.filepath = OUT.replace('.png', '_' + tag + '.png')
    bpy.ops.render.render(write_still=True)
print('done')
