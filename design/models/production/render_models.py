"""Render the actual GLBs in Blender; save editable .blend copies and contact sheets.

blender --background --factory-startup --python render_models.py -- --ids hero
The extra display transforms exist only in preview scenes, never in delivered GLBs.
"""
import argparse,json,math,sys
from pathlib import Path
import bpy
from mathutils import Vector

ROOT=Path(__file__).resolve().parent
SPECS=json.loads((ROOT.parent/'contract.json').read_text())['models']

def clear():
    bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
    for blocks in (bpy.data.meshes,bpy.data.curves,bpy.data.cameras,bpy.data.lights,bpy.data.materials):
        for block in list(blocks):
            if block.users==0:blocks.remove(block)

def point(obj,at):obj.rotation_euler=(Vector(at)-obj.location).to_track_quat('-Z','Y').to_euler()

def setup(width=1600,height=1100):
    scene=bpy.context.scene;scene.render.engine='BLENDER_EEVEE'
    scene.render.resolution_x=width;scene.render.resolution_y=height;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG';scene.render.film_transparent=False
    scene.world.color=(.35,.35,.35)
    scene.world.use_nodes=True;scene.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.34,.39,.49,1)
    scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.45
    scene.view_settings.view_transform='AgX'
    scene.render.image_settings.color_mode='RGBA'
    for name,pos,power,size,color in [('Key',(-3,-4,6),650,5,(1,.87,.76)),('Fill',(4,-2,3),500,4,(.71,.83,1)),('Rim',(1,3,5),800,3,(1,.65,.76))]:
        data=bpy.data.lights.new(name,'AREA');data.energy=power;data.shape='DISK';data.size=size;data.color=color
        ob=bpy.data.objects.new(name,data);scene.collection.objects.link(ob);ob.location=pos;point(ob,(0,0,1))
    mat=bpy.data.materials.new('PREVIEW_background');mat.diffuse_color=(.20,.23,.29,1);mat.use_nodes=True
    bs=mat.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(.20,.23,.29,1);bs.inputs['Roughness'].default_value=.8
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.012));floor=bpy.context.object;floor.name='PREVIEW_floor';floor.data.materials.append(mat)
    data=bpy.data.cameras.new('PREVIEW_camera');cam=bpy.data.objects.new('PREVIEW_camera',data);scene.collection.objects.link(cam);scene.camera=cam
    data.type='ORTHO';data.lens=65
    return cam

def load(id):
    before=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(ROOT/'glb'/f'{id}.glb'))
    objects=[o for o in bpy.data.objects if o not in before]
    meshes=[o for o in objects if o.type=='MESH']
    roots=[o for o in objects if o.parent not in objects]
    return objects,meshes,roots

def bounds(meshes):
    bpy.context.view_layer.update()
    vv=[o.matrix_world@Vector(corner) for o in meshes for corner in o.bound_box]
    lo=Vector(tuple(min(v[k] for v in vv) for k in range(3)));hi=Vector(tuple(max(v[k] for v in vv) for k in range(3)))
    return lo,hi

def frame(cam,meshes,az=24,elev=10,margin=1.23):
    lo,hi=bounds(meshes);center=(lo+hi)/2;size=hi-lo
    az=math.radians(az);el=math.radians(elev);distance=max(size)*6
    cam.location=center+Vector((math.sin(az)*math.cos(el),-math.cos(az)*math.cos(el),math.sin(el)))*distance
    point(cam,center)
    bpy.context.view_layer.update()
    inv=cam.matrix_world.inverted();p=[inv@(o.matrix_world@Vector(c)) for o in meshes for c in o.bound_box]
    aspect=bpy.context.scene.render.resolution_x/bpy.context.scene.render.resolution_y
    cam.data.ortho_scale=margin*max((max(v.y for v in p)-min(v.y for v in p))*aspect,max(v.x for v in p)-min(v.x for v in p))

def render_file(path):
    bpy.context.scene.render.filepath=str(path);bpy.ops.render.render(write_still=True)

def label(text,location,size=.065):
    data=bpy.data.curves.new('PREVIEW_caption','FONT');data.body=text;data.align_x='CENTER';data.size=size
    obj=bpy.data.objects.new('PREVIEW_caption',data);bpy.context.scene.collection.objects.link(obj)
    obj.location=location;obj.rotation_euler=(math.pi/2,0,0)
    mat=bpy.data.materials.get('PREVIEW_type')
    if not mat:
        mat=bpy.data.materials.new('PREVIEW_type');mat.diffuse_color=(.78,.82,.90,1);mat.use_nodes=True
        bs=mat.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(.78,.82,.90,1)
        bs.inputs['Emission Color'].default_value=(.78,.82,.90,1);bs.inputs['Emission Strength'].default_value=.8
    obj.data.materials.append(mat)

def individual(id):
    clear();objects,meshes,roots=load(id)
    (ROOT/'blend').mkdir(exist_ok=True);(ROOT/'renders').mkdir(exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blend'/f'{id}.blend'))
    # Contract requires roots sharing origins; fan them apart for product previews.
    if id=='blade':
        for o in roots:
            if o.name=='scabbard':o.location.x+=.34
    if id=='gauntlets':
        for o in roots:o.location.x+=-.185 if o.name=='gauntletR' else .185
    # Rotate weapons for a useful product view, keeping actual file axes unchanged.
    if id in ('pistol','shotgun','rocket','spread'):
        group=bpy.data.objects.new('PREVIEW_orientation',None);bpy.context.scene.collection.objects.link(group)
        for o in roots:o.parent=group
        group.rotation_euler=(-math.pi/2,0,-math.pi/2)
    cam=setup()
    lo,hi=bounds(meshes)
    # Put weapons above the stage floor, without moving geometry inside their roots.
    dz=-lo.z+.018
    for o in [o for o in bpy.data.objects if o.name=='PREVIEW_orientation'] or roots:o.location.z+=dz
    for name,az,elev in [('three-quarter',25,10),('front',0,0),('back',180,6)]:
        frame(cam,meshes,az,elev);render_file(ROOT/'renders'/f'{id}-{name}.png')
    if id=='spread':
        group.rotation_euler=(0,0,0)
        bpy.data.objects['PREVIEW_floor'].hide_render=True
        frame(cam,meshes,0,0)
        render_file(ROOT/'renders'/'spread-native-top.png')
    print('RENDERED '+id,flush=True)

def gallery(ids,filename,cols=4):
    clear();allmeshes=[];height=1.55;gapx=1.4;gapz=2.15
    for idx,id in enumerate(ids):
        objects,meshes,roots=load(id)
        if id=='blade':
            for o in roots:
                if o.name.startswith('scabbard'):o.location.x+=.34
        if id=='gauntlets':
            for j,o in enumerate(roots):o.location.x+=(-.185 if j==0 else .185)
        group=bpy.data.objects.new('PREVIEW_'+id,None);bpy.context.scene.collection.objects.link(group)
        for o in roots:o.parent=group
        if id in ('pistol','shotgun','rocket','spread'):group.rotation_euler=(-math.pi/2,0,-math.pi/2)
        group.rotation_euler.z+=math.radians(-12)
        lo,hi=bounds(meshes);factor=min(height/(hi.z-lo.z),1.13/(hi.x-lo.x));group.scale=(factor,)*3
        lo,hi=bounds(meshes)
        row=idx//cols;col=idx%cols
        group.location.x=col*gapx-(lo.x+hi.x)/2
        group.location.z=-row*gapz-lo.z
        label(id.upper(),(col*gapx,-.18,-row*gapz-.17),.105)
        allmeshes+=meshes
    width,height=(2400,1150) if len(ids)>8 else ((1600,1450) if cols==3 else (2100,1350))
    cam=setup(width,height)
    center_x=(cols-1)*gapx/2;center_z=-((len(ids)-1)//cols)*gapz/2+.7
    for name,offset,energy in [('Key',(-2,-4,4),1100),('Fill',(4,-3,1),900),('Rim',(0,3,3),1300)]:
        ob=bpy.data.objects[name];ob.location=(center_x+offset[0],offset[1],center_z+offset[2]);ob.data.energy=energy;ob.data.size=6
        point(ob,(center_x,0,center_z))
    bpy.data.objects['PREVIEW_floor'].hide_render=True
    frame(cam,allmeshes,0,3,1.17);render_file(ROOT/'renders'/filename)

def main():
    p=argparse.ArgumentParser();p.add_argument('--ids',nargs='*');p.add_argument('--gallery',action='store_true');p.add_argument('--gallery-only',action='store_true');args=p.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    if not args.gallery_only:
        for id in args.ids or [s['id'] for s in SPECS]:individual(id)
    if args.gallery:
        gallery([s['id'] for s in SPECS],'all-models.png',7)
        gallery(['hero','imp','wisp','brute','gunner','dummy'],'characters.png',3)
        gallery(['blade','gauntlets','whip','scythe','pistol','shotgun','rocket','spread'],'weapons.png',4)

if __name__=='__main__':main()
