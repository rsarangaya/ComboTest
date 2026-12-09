# Shared by make_player.py and make_outfits.py: slim a VRoid character for the web game and export it as .glb.
import bpy, json, struct
from mathutils import Matrix

def _activate(ob):
    for o in list(bpy.context.view_layer.objects):
        if o is not None:
            o.select_set(False)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)

def blink_index(vrm_path):
    """which morph target of the face is Fcl_EYE_Close (the importer names them target_N)"""
    with open(vrm_path, 'rb') as f:
        f.read(12)
        n, _ = struct.unpack('<II', f.read(8))
        j = json.loads(f.read(n))
    for m in j['meshes']:
        tn = (m.get('extras') or {}).get('targetNames') or (m['primitives'][0].get('extras') or {}).get('targetNames')
        if tn:
            for i, t in enumerate(tn):
                if t.endswith('EYE_Close'):
                    return i
    return None

def optimise(arm, ratio=0.5, tex=512, face_tex=1024, blink=None):
    """fewer triangles on the body, clothes and hair (the face keeps all of its own), and smaller textures"""
    arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    meshes = [c for c in arm.children_recursive if c.type == 'MESH']
    for ob in meshes:
        if ob.name.startswith('Face') or len(ob.data.polygons) < 3000:
            continue
        mod = ob.modifiers.new('slim', 'DECIMATE')
        mod.ratio = ratio
        _activate(ob)
        bpy.ops.object.modifier_move_to_index(modifier='slim', index=0)
        bpy.ops.object.modifier_apply(modifier='slim')
    for ob in meshes:                             # keep only the blink (and the basis) of the face's expressions
        keys = ob.data.shape_keys
        if keys:
            for kb in list(keys.key_blocks)[1:]:
                if kb.name != 'target_%s' % blink:
                    ob.shape_key_remove(kb)
                else:
                    kb.name = 'blink'
    for ob in meshes:                             # the game's cel shader uses colour only: drop normal maps and other non-colour data
        for m in ob.data.materials:
            if not m or not m.node_tree:
                continue
            for n in list(m.node_tree.nodes):
                if n.type == 'TEX_IMAGE' and (n.image is None or n.image.colorspace_settings.name != 'sRGB' or not n.outputs['Color'].links):
                    m.node_tree.nodes.remove(n)
    seen = set()
    for ob in meshes:
        for m in ob.data.materials:
            if not m or not m.node_tree:
                continue
            facey = any(k in m.name for k in ('Face', 'Eye', 'Brow', 'Mouth'))
            for n in m.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image and n.image.name not in seen and n.image.size[0] > 0:
                    seen.add(n.image.name)
                    lim = face_tex if facey else tex
                    w, h = n.image.size
                    if max(w, h) > lim:
                        k = lim / max(w, h)
                        n.image.scale(max(1, int(w * k)), max(1, int(h * k)))
                        n.image.pack()
    arm.data.pose_position = 'POSE'
    return sum(len(o.data.polygons) for o in meshes)

def export(arm, path):
    for pb in arm.pose.bones:                      # export the rest pose
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    arm.location = (0, 0, 0)
    arm.scale = (1, 1, 1)
    bpy.context.view_layer.update()
    _activate(arm)
    for ch in arm.children_recursive:
        ch.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_skins=True, export_animations=False,
                              export_morph=True, export_yup=True)
