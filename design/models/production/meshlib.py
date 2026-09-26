"""Small deterministic mesh modeller and strict, texture-free GLB writer.

All authoring coordinates are the game's glTF coordinates: X right, Y up, Z front.
Geometry is original; reference GLBs are neither opened nor imported.
"""
from __future__ import annotations
import json, math, struct
from collections import defaultdict
from pathlib import Path

PI = math.pi

def add(a, b): return tuple(x+y for x,y in zip(a,b))
def sub(a, b): return tuple(x-y for x,y in zip(a,b))
def mul(a, s): return tuple(x*s for x in a)
def dot(a, b): return sum(x*y for x,y in zip(a,b))
def cross(a, b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
def unit(a):
    d=math.sqrt(dot(a,a))
    return mul(a,1/d) if d>1e-15 else (0.,1.,0.)
def lerp(a,b,t): return add(mul(a,1-t),mul(b,t))
def srgb(hexcolor):
    c=[int(hexcolor[i:i+2],16)/255 for i in (1,3,5)]
    return [v/12.92 if v<=0.04045 else ((v+0.055)/1.055)**2.4 for v in c]

class Mesh:
    def __init__(self, vertices, faces, material):
        self.v=[tuple(float(x) for x in p) for p in vertices]
        self.f=[tuple(f) for f in faces]
        self.material=material
        # A connected shell has a consistently outward orientation.
        vol=sum(dot(self.v[a],cross(self.v[b],self.v[c])) for a,b,c in self.f)
        if vol<0: self.f=[(a,c,b) for a,b,c in self.f]
    def move(self,p):
        self.v=[add(v,p) for v in self.v]; return self
    def transform(self,fn):
        self.v=[fn(v) for v in self.v]; return self
    def mirror(self):
        self.v=[(-x,y,z) for x,y,z in self.v]
        self.f=[(a,c,b) for a,b,c in self.f]; return self
    def subdivide(self,levels=1):
        for _ in range(levels):
            cache={};faces=[]
            def midpoint(a,b):
                key=tuple(sorted((a,b)))
                if key not in cache:
                    cache[key]=len(self.v);self.v.append(lerp(self.v[a],self.v[b],.5))
                return cache[key]
            for a,b,c in self.f:
                ab=midpoint(a,b);bc=midpoint(b,c);ca=midpoint(c,a)
                faces.extend([(a,ab,ca),(ab,b,bc),(ca,bc,c),(ab,bc,ca)])
            self.f=faces
        return self
    def normals(self):
        n=[[0.,0.,0.] for _ in self.v]
        for a,b,c in self.f:
            normal=cross(sub(self.v[b],self.v[a]),sub(self.v[c],self.v[a]))
            for i in (a,b,c):
                for k in range(3): n[i][k]+=normal[k]
        return [unit(v) for v in n]

def rings_mesh(rings,mat,cap=True):
    n=len(rings[0]); v=[p for ring in rings for p in ring]; f=[]
    for r in range(len(rings)-1):
        for j in range(n):
            k=(j+1)%n; a=r*n+j; b=(r+1)*n+j; c=(r+1)*n+k; d=r*n+k
            f.extend([(a,b,c),(a,c,d)])
    if cap:
        for r,reverse in ((0,False),(len(rings)-1,True)):
            center=tuple(sum(p[k] for p in rings[r])/n for k in range(3)); idx=len(v); v.append(center)
            for j in range(n):
                a=r*n+j; b=r*n+(j+1)%n
                f.append((idx,b,a) if reverse else (idx,a,b))
    return Mesh(v,f,mat)

def loft(profiles,mat,n=16,power=1.,center=(0,0,0)):
    """Profiles: (y, halfwidth, halfdepth[, centerX, centerZ]); soft shaped volumes."""
    rings=[]
    for p in profiles:
        y,rx,rz=p[:3]; cx=p[3] if len(p)>3 else 0; cz=p[4] if len(p)>4 else 0
        rings.append([(cx+rx*math.copysign(abs(math.cos(2*PI*j/n))**power,math.cos(2*PI*j/n)),y,
                       cz+rz*math.copysign(abs(math.sin(2*PI*j/n))**power,math.sin(2*PI*j/n))) for j in range(n)])
    return rings_mesh(rings,mat).move(center)

def ellipsoid(c,r,mat,n=16,lat=10):
    v=[(c[0],c[1]-r[1],c[2])]; f=[]
    for i in range(1,lat):
        phi=-PI/2+PI*i/lat
        for j in range(n):
            t=2*PI*j/n; v.append((c[0]+r[0]*math.cos(phi)*math.cos(t),c[1]+r[1]*math.sin(phi),c[2]+r[2]*math.cos(phi)*math.sin(t)))
    top=len(v);v.append((c[0],c[1]+r[1],c[2]))
    for j in range(n):
        k=(j+1)%n;f.append((0,1+j,1+k)); f.append((top,1+(lat-2)*n+k,1+(lat-2)*n+j))
    for i in range(lat-2):
        for j in range(n):
            k=(j+1)%n;a=1+i*n+j;b=1+(i+1)*n+j;d=1+i*n+k;cc=1+(i+1)*n+k
            f.extend([(a,b,cc),(a,cc,d)])
    return Mesh(v,f,mat)

def sweep(points,radii,mat,n=10,flatten=1.):
    rings=[]; old_e=None
    for i,(p,r) in enumerate(zip(points,radii)):
        tangent=unit(sub(points[min(i+1,len(points)-1)],points[max(0,i-1)]))
        ref=(0,0,1) if abs(tangent[2])<.9 else (1,0,0)
        e=unit(cross(tangent,ref)); b=unit(cross(tangent,e))
        if old_e is not None and dot(old_e,e)<0: e=mul(e,-1); b=mul(b,-1)
        old_e=e
        rings.append([add(p,add(mul(e,r*math.cos(2*PI*j/n)),mul(b,r*flatten*math.sin(2*PI*j/n)))) for j in range(n)])
    return rings_mesh(rings,mat)

def rod(a,b,r,mat,n=12,r2=None):
    d=sub(b,a)
    return sweep([a,lerp(a,b,.08),lerp(a,b,.92),b],[r*.8,r,r if r2 is None else r2,(r if r2 is None else r2)*.8],mat,n)

def smooth_sweep(points,radii,mat,n=12,flatten=1.,steps=4):
    """Catmull-Rom sweep for coherent sculpted hair locks and organic bends."""
    pp=[];rr=[]
    for i in range(len(points)-1):
        p0=points[max(0,i-1)];p1=points[i];p2=points[i+1];p3=points[min(len(points)-1,i+2)]
        for j in range(steps):
            t=j/steps
            pp.append(tuple(.5*((2*p1[k])+(-p0[k]+p2[k])*t+(2*p0[k]-5*p1[k]+4*p2[k]-p3[k])*t*t+(-p0[k]+3*p1[k]-3*p2[k]+p3[k])*t*t*t) for k in range(3)))
            rr.append(radii[i]*(1-t)+radii[i+1]*t)
    pp.append(points[-1]);rr.append(radii[-1]);return sweep(pp,rr,mat,n,flatten)

def torus(c,major,minor,mat,axis='y',n=24,m=6,ellipse=1.):
    v=[];f=[]
    for i in range(n):
        t=2*PI*i/n
        for j in range(m):
            q=2*PI*j/m; rr=major+minor*math.cos(q)
            p=(rr*math.cos(t),minor*math.sin(q),rr*math.sin(t)*ellipse)
            if axis=='z': p=(p[0],p[2],p[1])
            if axis=='x': p=(p[1],p[0],p[2])
            v.append(add(c,p))
    for i in range(n):
        for j in range(m):
            a=i*m+j;b=((i+1)%n)*m+j;cc=((i+1)%n)*m+(j+1)%m;d=i*m+(j+1)%m
            f.extend([(a,b,cc),(a,cc,d)])
    return Mesh(v,f,mat)

def hollow_y(profiles,thickness,mat,n=16,power=1.):
    """Watertight cuff/tube shell with an actual open channel, not capped solid."""
    rings=[]
    for p in profiles:
        y,rx,rz=p[:3];cz=p[3] if len(p)>3 else 0
        rings.append([(rx*math.copysign(abs(math.cos(2*PI*j/n))**power,math.cos(2*PI*j/n)),y,
                       cz+rz*math.copysign(abs(math.sin(2*PI*j/n))**power,math.sin(2*PI*j/n))) for j in range(n)])
    for p in reversed(profiles):
        y,rx,rz=p[:3];cz=p[3] if len(p)>3 else 0
        rings.append([((rx-thickness)*math.copysign(abs(math.cos(2*PI*j/n))**power,math.cos(2*PI*j/n)),y,
                       cz+(rz-thickness)*math.copysign(abs(math.sin(2*PI*j/n))**power,math.sin(2*PI*j/n))) for j in range(n)])
    rings.append(rings[0]); mesh=rings_mesh(rings,mat,False)
    # Merge final seam vertices, so every edge belongs to exactly two triangles.
    end=(len(rings)-1)*n
    mesh.f=[tuple(i-end if i>=end else i for i in f) for f in mesh.f];mesh.v=mesh.v[:end]
    return mesh

def _triangulate(poly):
    # Ear-clipping supports concave fangs, coat panels and crescent blades.
    area=sum(poly[i][0]*poly[(i+1)%len(poly)][1]-poly[(i+1)%len(poly)][0]*poly[i][1] for i in range(len(poly)))
    ids=list(range(len(poly))); out=[]
    if area<0: ids.reverse()
    def orient(a,b,c): return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    while len(ids)>3:
        found=False
        for k in range(len(ids)):
            a,b,c=ids[k-1],ids[k],ids[(k+1)%len(ids)]
            if orient(poly[a],poly[b],poly[c])<=1e-10:continue
            inside=False
            for d in ids:
                if d in (a,b,c):continue
                if all(orient(poly[u],poly[w],poly[d])>=-1e-10 for u,w in ((a,b),(b,c),(c,a))):inside=True;break
            if inside:continue
            out.append((a,b,c));ids.pop(k);found=True;break
        if not found:raise ValueError('Non-simple polygon or collinear ears: '+str(poly))
    out.append(tuple(ids));return out

def plate(poly,depth,mat,z=0.,bevel=.06):
    poly=[tuple(p) for p in poly]
    area=sum(poly[i][0]*poly[(i+1)%len(poly)][1]-poly[(i+1)%len(poly)][0]*poly[i][1] for i in range(len(poly)))
    if area<0:poly.reverse()
    cx=sum(p[0] for p in poly)/len(poly);cy=sum(p[1] for p in poly)/len(poly)
    rings=[]
    for dz,scale in ((-depth/2,1-bevel),(-depth*.32,1),(depth*.32,1),(depth/2,1-bevel)):
        rings.append([(cx+(x-cx)*scale,cy+(y-cy)*scale,z+dz) for x,y in poly])
    n=len(poly);v=[p for r in rings for p in r];f=[]
    for i in range(3):
        for j in range(n):
            k=(j+1)%n;a=i*n+j;b=i*n+k;cc=(i+1)*n+k;d=(i+1)*n+j
            f.extend([(a,b,cc),(a,cc,d)])
    for a,b,c in _triangulate(poly): f.extend([(c,b,a),(3*n+a,3*n+b,3*n+c)])
    return Mesh(v,f,mat)

def box(c,size,mat,bevel=.14):
    x,y,z=size
    # Eight-sided outline and four depth rings round all silhouette edges.
    k=min(x,y)*bevel
    p=[(-x/2+k,-y/2),(x/2-k,-y/2),(x/2,-y/2+k),(x/2,y/2-k),(x/2-k,y/2),(-x/2+k,y/2),(-x/2,y/2-k),(-x/2,-y/2+k)]
    return plate(p,z,mat,bevel=bevel/2).move(c)

class Asset:
    def __init__(self,spec,finishes):
        self.spec=spec;self.finishes=finishes;self.parts=defaultdict(list)
        self.world={}
        for nd in spec['nodes']:
            self.world[nd['name']]=add(self.world[nd['parent']],nd['t']) if nd['parent'] else tuple(nd['t'])
    def put(self,node,*meshes): self.parts[node].extend(meshes)
    def at(self,node,*meshes):
        for mesh in meshes:mesh.move(mul(self.world[node],-1))
        self.put(node,*meshes)
    def save(self,path):
        spec=self.spec;blob=bytearray();views=[];access=[];meshes=[];nodes=[]
        matids={m['name']:i for i,m in enumerate(spec['materials'])}
        def accessor(data,fmt,kind,component,minimum=None,maximum=None,target=34962):
            while len(blob)%4:blob.append(0)
            off=len(blob);flat=[v for p in data for v in p] if kind!='SCALAR' else data
            blob.extend(struct.pack('<'+fmt*len(flat),*flat));vi=len(views)
            views.append({'buffer':0,'byteOffset':off,'byteLength':len(blob)-off,'target':target})
            a={'bufferView':vi,'componentType':component,'count':len(data),'type':kind}
            if minimum is not None:a.update(min=minimum,max=maximum)
            access.append(a);return len(access)-1
        names={n['name']:i for i,n in enumerate(spec['nodes'])}
        for nd in spec['nodes']:
            node={'name':nd['name'],'translation':nd['t']}
            children=[names[n['name']] for n in spec['nodes'] if n['parent']==nd['name']]
            if children:node['children']=children
            groups=defaultdict(list)
            for part in self.parts[nd['name']]:groups[part.material].append(part)
            if groups:
                prim=[]
                for material,parts in groups.items():
                    vv=[];nn=[];ii=[]
                    for part in parts:
                        offset=len(vv);vv.extend(part.v);nn.extend(part.normals());ii.extend(offset+i for f in part.f for i in f)
                    mn=[min(v[k] for v in vv) for k in range(3)];mx=[max(v[k] for v in vv) for k in range(3)]
                    pos=accessor(vv,'f','VEC3',5126,mn,mx);normal=accessor(nn,'f','VEC3',5126)
                    indices=accessor(ii,'I','SCALAR',5125,target=34963)
                    prim.append({'attributes':{'POSITION':pos,'NORMAL':normal},'indices':indices,'material':matids[material],'mode':4})
                node['mesh']=len(meshes);meshes.append({'name':nd['name']+'_geometry','primitives':prim})
            nodes.append(node)
        mats=[]
        for m in spec['materials']:
            finish=self.finishes[m['finish']];rgb=srgb(m['color'])
            material={'name':m['name'],'pbrMetallicRoughness':{'baseColorFactor':rgb+[1.], 'metallicFactor':finish['metallic'],'roughnessFactor':finish['roughness']}}
            if finish.get('emissive'): material['emissiveFactor']=rgb
            mats.append(material)
        doc={'asset':{'version':'2.0','generator':'HackNSlash original mesh production v1'},'scene':0,'scenes':[{'nodes':[names[n['name']] for n in spec['nodes'] if n['parent'] is None]}],
             'nodes':nodes,'meshes':meshes,'materials':mats,'accessors':access,'bufferViews':views,'buffers':[{'byteLength':len(blob)}]}
        js=json.dumps(doc,separators=(',',':')).encode();js+=b' '*((-len(js))%4);blob+=b'\0'*((-len(blob))%4)
        out=struct.pack('<III',0x46546c67,2,12+8+len(js)+8+len(blob))+struct.pack('<II',len(js),0x4e4f534a)+js+struct.pack('<II',len(blob),0x004e4942)+blob
        Path(path).parent.mkdir(parents=True,exist_ok=True);Path(path).write_bytes(out)
        return {'id':spec['id'],'triangles':sum(len(p.f) for parts in self.parts.values() for p in parts),'bytes':len(out),'materials':len(mats),'parts':sum(len(x) for x in self.parts.values())}
