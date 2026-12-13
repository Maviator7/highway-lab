"""Blender background build. Run from the project root with blender -b -t 4 -P art/fastback.py."""
import bpy, bmesh, os, math, struct
from math import pi,sin,cos
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
materials=[]
for name,col,metal,r in [
 ('Sunburst',(1,.385,.016),.55,.22),('Glass',(.016,.03,.055),.49,.115),
 ('Rubber',(.011,.014,.019),.05,.64),('Titanium',(.27,.31,.36),.9,.22),
 ('Ruby',(.9,.012,.005),.24,.23),('Porcelain',(.89,.89,.83),.13,.31),
 ('Carbon',(.02,.026,.03),.38,.31)]:
 m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*col,1)
 bs=m.node_tree.nodes.get('Principled BSDF')
 bs.inputs['Base Color'].default_value=m.diffuse_color;bs.inputs['Metallic'].default_value=metal;bs.inputs['Roughness'].default_value=r
 materials.append(m)
def finish(o,name,material,bev=0,smooth=False):
 o.name=name;o.data.materials.append(materials[material])
 if smooth:
  for f in o.data.polygons:f.use_smooth=True
 if bev:
  mod=o.modifiers.new('Rolled edges','BEVEL');mod.width=bev;mod.segments=3;mod.harden_normals=True
  o.modifiers.new('Surface normals','WEIGHTED_NORMAL')
 return o
def box(name,mat,pos,dim,b=.01):
 bpy.ops.mesh.primitive_cube_add(size=1,location=pos);o=bpy.context.object
 for v in o.data.vertices:v.co=Vector(tuple(a*c for a,c in zip(v.co,dim)))
 return finish(o,name,mat,b)
def tube(name,mat,pos,r,depth,rot=(0,pi/2,0),bev=.005):
 bpy.ops.mesh.primitive_cylinder_add(vertices=40,radius=r,depth=depth,location=pos,rotation=rot)
 return finish(bpy.context.object,name,mat,bev)
def loft(name,mat,sections,profile):
 verts=[];faces=[];n=len(profile)
 for j,(y,w,base,top) in enumerate(sections):
  for x,u in profile:verts.append((x*w,y,base+(top-base)*u))
  if j:
   for i in range(n):
    a=(j-1)*n+i;b=(j-1)*n+(i+1)%n
    faces.append((a,b,b+n,a+n))
 faces.extend([tuple(range(n)),tuple(range(len(verts)-n,len(verts)))])
 mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(mesh);bm.free()
 o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o);finish(o,name,mat,0,True)
 sub=o.modifiers.new('Continuous skin','SUBSURF');sub.levels=2
 return o
def mirror(half):return half+[(-x,h) for x,h in half[::-1]]
loft('Monocoque',0,[(-2.29,.80,.225,.95),(-2.28,.845,.218,1.0),(-2.22,.917,.175,1.04),(-2.06,.96,.165,1.055),(-1.76,.985,.165,1.05),(-1.43,.983,.16,1.03),(-.89,.94,.16,1.01),(0,.925,.16,.967),(.88,.93,.16,.914),(1.41,.978,.16,.901),(1.8,.96,.16,.865),(2.12,.926,.17,.773),(2.26,.844,.18,.726),(2.29,.71,.18,.667)],mirror([(.67,0),(.9,.035),(.951,.145),(.976,.22),(.965,.49),(.998,.74),(1,.82),(.991,.86),(.953,.91),(.875,.987),(.79,.984),(.67,.966),(.45,.995)]))
roof=[(-1.87,.78,.936,1.024),(-1.63,.84,.95,1.09),(-1.22,.86,.938,1.28),(-.84,.87,.913,1.437),(-.56,.87,.899,1.47),(.16,.875,.89,1.475),(.45,.875,.891,1.413),(1.07,.84,.86,.994),(1.25,.79,.835,.905)]
loft('Panoramic canopy',1,roof,mirror([(.9,0),(1,.06),(.954,.24),(.816,.876),(.755,.95),(.56,.99),(.2,1)]))
for k in [-1,1]:
 loft('Roof rail',0,roof,[(k*x,h) for x,h in [(.69,.91),(.72,.976),(.815,.967),(.874,.81),(.80,.79)]])
 box('B pillar',6,(k*.789,-.19,1.14),(.046,.079,.52),.016).rotation_euler.y=-k*.27
 box('Skirt',6,(k*.89,0,.189),(.09,2.4,.079),.026)
 box('Door handle',3,(k*.914,-.65,.817),(.04,.217,.036),.015)
 box('Mirror stem',6,(k*.898,.603,.97),(.205,.08,.055),.016)
 box('Wing mirror',0,(k*1.026,.59,1.01),(.246,.187,.142),.057)
 box('Mirror',1,(k*1.03,.498,1.008),(.195,.02,.098),.01)
 for y in (-1.426,1.424):
  tube('Sidewall',2,(k*.864,y,.349),.35,.252,bev=.04)
  tube('Rim',3,(k*.989,y,.349),.258,.022)
  tube('Brake',6,(k*1.002,y,.349),.232,.011)
  tube('Hub',3,(k*1.013,y,.349),.055,.019)
  for j in range(10):
   a=pi*j/5
   box('Spoke',3,(k*1.013,y+.14*cos(a),.349+.14*sin(a)),(.022,.212,.027),.006).rotation_euler.x=a+.16
 box('Tail light housing',6,(k*.608,-2.274,.852),(.565,.085,.125),.03)
 for j in range(4):
  box('Tail segment',4,(k*(.405+j*.131),-2.323,.86),(.117,.02,.037),.009)
 box('Reflector',4,(k*.681,-2.285,.376),(.255,.035,.029),.009)
 box('LED',5,(k*.591,2.239,.641),(.48,.061,.055),.02)
 tube('Exhaust collar',3,(k*.63,-2.324,.244),.08,.125,(pi/2,0,0))
 tube('Exhaust',2,(k*.63,-2.391,.244),.067,.01,(pi/2,0,0))
 box('Bumper shoulder',0,(k*.609,-2.217,.513),(.568,.221,.3),.105)
 box('Air vent',6,(k*.767,-2.301,.453),(.155,.046,.137),.021)
 box('Bumper accent',6,(k*.452,-2.299,.722),(.683,.01,.013),.004)
 box('Lower red',4,(k*.62,-2.318,.389),(.23,.021,.032),.009)
box('Bridge',6,(0,-2.287,.865),(.76,.046,.065))
box('Trunk lip',0,(0,-2.209,1.017),(1.655,.193,.044),.021)
box('Badge',3,(0,-2.319,.844),(.1,.02,.032))
box('Licence recess',6,(0,-2.291,.55),(.483,.024,.237),.012)
box('Plate',5,(0,-2.31,.55),(.415,.017,.185),.009)
for k in [-1,1]:box('Plate bolt',3,(k*.165,-2.321,.608),(.015,.012,.014))
box('Diffuser',6,(0,-2.168,.234),(1.752,.35,.228),.08)
for i in range(-3,4):box('Fin',2,(i*.119,-2.22,.21),(.015,.213,.146))
box('Radiator grille',6,(0,2.243,.389),(1.51,.12,.272),.051)
box('Chin',2,(0,2.202,.183),(1.77,.177,.062))
box('Rear glass lower trim',6,(0,-1.741,1.053),(1.321,.049,.031))
box('CHMSL',4,(0,-1.732,1.078),(.58,.035,.019))
box('Shark fin',6,(0,-.678,1.493),(.065,.155,.064),.024)
for i in range(7):
 y=-1.57+i*.086
 box('Defroster',6,(0,y,1.124+.44*(y+1.57)),(1.16,.008,.004),.001)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('art/Sunburst.blend'))
# Bake the evaluated bevels and split normals into a compact indexed web mesh.
dg=bpy.context.evaluated_depsgraph_get()
with open('src/assets/fastback.bin','wb') as out:
 for m in materials:
  lookup={};verts=[];indices=[]
  for obj in bpy.context.scene.objects:
   if obj.active_material!=m:continue
   ev=obj.evaluated_get(dg);mesh=ev.to_mesh();mesh.calc_loop_triangles()
   for t in mesh.loop_triangles:
    for i in t.loops:
     a=ev.matrix_world @ mesh.vertices[mesh.loops[i].vertex_index].co
     n=ev.matrix_world.to_3x3() @ mesh.corner_normals[i].vector
     key=tuple(round(f,5) for f in (a.x,a.z,-a.y,n.x,n.z,-n.y))
     if key not in lookup:lookup[key]=len(lookup);verts.extend(key)
     indices.append(lookup[key])
   ev.to_mesh_clear()
  print(m.name,len(lookup),len(indices)//3)
  out.write(struct.pack('<II',len(lookup),len(indices)));out.write(struct.pack('<%df'%len(verts),*verts));out.write(struct.pack('<%dI'%len(indices),*indices))
