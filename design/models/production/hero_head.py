"""The hero's head (node 'head'): skull, ears, nose, the face decals and the hair (playtest 2: decision 5a, the
hair rewrite, and the half-lidded eyes the user liked).

Head-node coordinates, metres: X = the character's left, Y up, Z front. The skull is a loft; every face detail is a
thin closed decal laid onto it (no ink outline is drawn on heroEyeWhite / heroIris / heroInk); the hair is one closed
mass 20-32 mm off the skull plus individual round locks rooted inside it. The build checks the hair: locks rooted at
least 10 mm into the mass, bends of at least 1.5 lock radii, nothing hanging off the head, no lock in front of the eyes
from the front, the 3/4 views or the game camera.
"""
from meshlib import *

STRICT=True  # the build fails on a hair check (tools may turn it off to look at a draft)

# --- Skull ---------------------------------------------------------------------------------------------------------
SKULL_POWER=.83
SKULL=[(-.059,.037,.052,0,.035),(-.041,.066,.074,0,.029),(-.005,.101,.09,0,.017),(.042,.125,.105,0,.004),
       (.093,.133,.109,0,0),(.16,.133,.111,0,0),(.207,.11,.095,0,0),(.229,.055,.053,0,0)]
_E=2/SKULL_POWER

def _section(y):
    if y<SKULL[0][0] or y>SKULL[-1][0]:return None
    for a,b in zip(SKULL,SKULL[1:]):
        if a[0]<=y<=b[0]:
            t=(y-a[0])/(b[0]-a[0]);return tuple(a[k]*(1-t)+b[k]*t for k in (1,2,3,4))

def _inside(p):
    s=_section(p[1])
    if s is None:return False
    rx,rz,cx,cz=s
    return abs((p[0]-cx)/rx)**_E+abs((p[2]-cz)/rz)**_E<=1

# --- Spherical frame of the hair: az 0 = front (+Z), 90 = the character's left (+X); pol 0 = straight up ------------
CENTER=(0.,.10,0.)

def dirv(az,pol):
    a=math.radians(az);p=math.radians(pol)
    return (math.sin(p)*math.sin(a),math.cos(p),math.sin(p)*math.cos(a))

def _azpol(d):
    return math.degrees(math.atan2(d[0],d[2])),math.degrees(math.acos(max(-1.,min(1.,d[1]))))

def skull_r(d):
    """Distance from CENTER to the skull surface along the unit direction d (the loft's exact section shape)."""
    lo,hi=0.,.34
    for _ in range(36):
        mid=(lo+hi)/2
        if _inside(add(CENTER,mul(d,mid))):lo=mid
        else:hi=mid
    return lo

def _interp(keys,x):
    if x<=keys[0][0]:return keys[0][1]
    for (a,va),(b,vb) in zip(keys,keys[1:]):
        if x<=b:t=(x-a)/(b-a);t=t*t*(3-2*t);return va*(1-t)+vb*t
    return keys[-1][1]

def _fold(az):return abs((az+180)%360-180)

# Hairline: the polar angle where the mass meets the skin, by |az| (forehead high, temples, over the ears, the nape).
HAIRLINE=[(0,61),(25,65),(50,78),(68,88),(90,93),(112,102),(145,119),(180,126)]
# Mass thickness off the skull well above the hairline (front, temples, over the ears, the back of the head).
THICK=[(0,.022),(60,.023),(90,.026),(130,.030),(180,.032)]
EDGE=.012     # thickness where the mass meets the hairline
TAPER=12.     # degrees above the hairline over which it thins to EDGE
TUCK=4.       # degrees below the hairline where the mass has dived 6 mm into the skull

def mass_offset(az,pol):
    """Height of the hair mass's outer surface above the skull (negative: tucked inside the skull)."""
    a=_fold(az);h=_interp(HAIRLINE,a);t=_interp(THICK,a)
    if pol<35:t=max(t,.028+(t-.028)*pol/35)
    s=h-pol
    if s>=TAPER:return t
    if s>=0:u=s/TAPER;return EDGE+(t-EDGE)*u*u*(3-2*u)
    return EDGE-(EDGE+.006)*min(1.,-s/TUCK)

def head_r(d):
    """skull_r smoothed over a 7 degree cone (the loft's flat crown cap and ring creases do not reach the hair)."""
    a=d;b=unit(cross(d,(0.,0.,1.) if abs(d[2])<.9 else (1.,0.,0.)));c=cross(a,b);k=math.radians(7)
    ring=[unit(add(mul(a,math.cos(k)),add(mul(b,math.sin(k)*math.cos(t)),mul(c,math.sin(k)*math.sin(t))))) for t in (2*PI*j/6 for j in range(6))]
    return (2*skull_r(d)+sum(skull_r(q) for q in ring))/8

def envelope(d):
    """Distance from CENTER to the outside of the head along d: the hair mass where it covers, else the skin."""
    az,pol=_azpol(d);return head_r(d)+max(0.,mass_offset(az,pol))

def hair_mass(mat='heroHair',n=48):
    """One closed shell: the outer surface follows the mass offset from the crown down past the hairline, where it
    dives 6 mm into the skull; the inner surface returns 12 mm inside the skull (never seen)."""
    rings=[]
    for i in range(10):
        rings.append([(az,4+(_interp(HAIRLINE,_fold(az))-TAPER-4)*i/9,None) for az in (360*j/n for j in range(n))])
    for dp in (-8,-4,-1.5,1,TUCK):
        rings.append([(az,_interp(HAIRLINE,_fold(az))+dp,None) for az in (360*j/n for j in range(n))])
    inner=[[(az,pol,-.012) for az,pol,_ in ring] for ring in reversed(rings[:10])]
    rings.append([(az,pol,-.012) for az,pol,_ in rings[-1]]);rings.extend(inner)
    pts=[]
    for ring in rings:
        row=[]
        for az,pol,h in ring:
            d=dirv(az,pol);row.append(add(CENTER,mul(d,head_r(d)+(mass_offset(az,pol) if h is None else h))))
        pts.append(row)
    return rings_mesh(pts,mat)

# --- Locks -------------------------------------------------------------------------------------------------------------
def walk(az,pol,heading,dist,curl=0.,steps=24):
    """Directions along a path over the head (a great circle that may turn): from (az, pol) setting off at `heading`
    (0 = toward the crown, 90 = toward +az, 180 = down), turning `curl` degrees in all (+ = toward +az when heading
    up), `dist` metres measured on the envelope."""
    a=math.radians(az);p=math.radians(pol);h=math.radians(heading)
    d=dirv(az,pol);north=(-math.cos(p)*math.sin(a),math.sin(p),-math.cos(p)*math.cos(a));east=(math.cos(a),0.,-math.sin(a))
    t=unit(add(mul(north,math.cos(h)),mul(east,math.sin(h))));out=[d];c=math.radians(curl)/steps
    for _ in range(steps):
        t=unit(add(mul(t,math.cos(c)),mul(cross(t,d),math.sin(c))))
        th=dist/steps/envelope(d);d,t=unit(add(mul(d,math.cos(th)),mul(t,math.sin(th)))),unit(sub(mul(t,math.cos(th)),mul(d,math.sin(th))))
        out.append(d)
    return out

def _smooth(u):u=max(0.,min(1.,u));return u*u*(3-2*u)

class Lock:
    """A round tapering lock: rooted `root` m inside the hair mass, lying `lie` m above the envelope (its centre
    line), lifting off by `lift` m at the tip from `rise` of its length on (the spike); `tip`: the share of its
    length in the tip colour."""
    def __init__(self,name,az,pol,heading,dist,r,lift=0.,curl=0.,rise=.5,lie=.004,root=.014,flatten=.8,tip=None,spacing=.0095):
        self.name=name;self.r=r;self.flatten=flatten;self.tip=tip
        dirs=walk(az,pol,heading,dist,curl);pts=[]
        for i,d in enumerate(dirs):
            s=i/(len(dirs)-1)
            dh=-root+(root+lie)*_smooth(s/.24)+lift*max(0.,(s-rise)/(1-rise))**1.6
            pts.append(add(CENTER,mul(d,envelope(d)+dh)))
        dense=catmull(pts,4);count=max(8,int(length(dense)/spacing)+2)
        self.path=resample(dense,count);self.radii=lock_radii(r,count)
    def meshes(self,mat='heroHair',tipmat='heroHairTip',n=12):
        up=unit(sub(self.path[0],CENTER));T,N=transport(self.path,up)
        if not self.tip:return [tube(self.path,self.radii,mat,n,self.flatten,frames=(T,N))]
        # the last `tip` share in the tip colour: the body ends in a flat cap 0.5 mm past its last ring, the tip grows
        # out of it from one ring further back, 7% thinner (two closed shells, no coplanar faces)
        k=int(len(self.path)*(1-self.tip));end=add(self.path[k],mul(T[k],.0005))
        body=tube(self.path[:k+1]+[end],self.radii[:k+1]+[0.],mat,n,self.flatten,frames=(T[:k+1]+[T[k]],N[:k+1]+[N[k]]))
        j=k-1;tip=tube(self.path[j:],[x*.93 for x in self.radii[j:]],tipmat,n,self.flatten,frames=(T[j:],N[j:]))
        return [body,tip]

def lock_radii(r,count,root=.75):
    out=[]
    for i in range(count):
        s=i/(count-1)
        if s<.2:out.append(r*(root+(1-root)*_smooth(s/.2)))
        else:out.append(r*max(.05,1-(s-.2)/.8)**.85)
    return out

def hair_locks():
    L=[]
    # Crest: the front swept up and back over the top, the tips rising nearly upright and fanning out (the spiky
    # read from the front; from behind they stand up instead of pointing at the camera).
    for name,az,pol,hd,dist,r,lift in (('crestR2',-50,55,-14,.15,.024,.055),('crestR1',-24,53,-6,.17,.027,.065),
                                      ('crestC',2,52,3,.18,.028,.07),('crestL1',27,53,9,.17,.027,.065),
                                      ('crestL2',52,56,15,.15,.024,.055),('crestR3',-76,58,-22,.13,.022,.05),
                                      ('crestL3',78,60,22,.13,.022,.05)):
        L.append(Lock(name,az,pol,hd,dist,r,lift,rise=.42))
    # One fringe lock falling diagonally over the forehead to the right, its tip above the right brow.
    L.append(Lock('fringe',18,40,207,.135,.021,.004,rise=.9,lie=.012))
    # Crown: falling down the back from the top, the tips flicking out (down and out, never toward the camera).
    for name,az,pol,hd,dist,r in (('crownC',180,18,180,.16,.028),('crownL',142,24,192,.15,.026),('crownR',218,24,168,.15,.026),
                                  ('crownL2',105,30,200,.13,.024),('crownR2',255,30,160,.13,.024),
                                  ('crownL3',72,22,212,.14,.025),('crownR3',288,22,148,.14,.025)):
        L.append(Lock(name,az,pol,hd,dist,r,.032,rise=.62))
    # Lower back to the nape.
    for name,az,pol,hd,dist,r in (('backL',165,66,186,.11,.023),('backR',195,66,174,.11,.023),
                                  ('backL2',130,62,196,.10,.021),('backR2',230,62,164,.10,.021),
                                  ('napeL',160,96,182,.07,.018),('napeR',200,96,178,.07,.018)):
        L.append(Lock(name,az,pol,hd,dist,r,.028,rise=.55))
    # Sides: down over and behind the ears, flaring out at the tips; a sideburn in front of the right ear.
    L.append(Lock('sideR0',-62,40,184,.12,.021,.02,rise=.6))
    for s,side in ((-1,'R'),(1,'L')):
        L.append(Lock('side'+side+'1',92*s,36,180,.13,.024,.035,rise=.55))
        L.append(Lock('side'+side+'2',120*s,36,180-12*s,.14,.024,.035,rise=.55))
    # The long lock: from the left temple down the cheek to the jaw, hugging it; its last quarter ember red.
    L.append(Lock('long',60,44,186,.20,.021,0.,curl=-10,rise=.95,lie=.003,tip=.25))
    return L

# --- Face ------------------------------------------------------------------------------------------------------------
# Left eye (x > 0); the right one is its mirror. Front view (x, y): the visible opening is the almond under the lid.
ALMOND=[(.031,.0835),(.040,.0905),(.053,.0935),(.068,.0945),(.082,.0935),(.093,.0905),(.0995,.0865),
        (.0935,.0820),(.081,.0775),(.066,.0738),(.051,.0748),(.039,.0785)]
IRIS_C=(.0645,.0825);IRIS_R=.0112;RING_R=.0128;PUPIL_R=.0050;GLINT_C=(.0690,.0848);GLINT_R=.0024
LID_LOW=[(.027,.0828),(.036,.0860),(.050,.0878),(.066,.0882),(.081,.0872),(.093,.0848),(.1015,.0822),(.1090,.0805)]
LID_UP=[(.027,.0848),(.035,.0918),(.049,.0972),(.066,.0995),(.082,.0990),(.095,.0968),(.104,.0930),(.1100,.0828)]
LASH_LOW=[(.056,.0732),(.068,.0733),(.081,.0767),(.092,.0810),(.0985,.0838)]
LASH_W=[.0003,.0007,.0008,.0006,.0002]
BROW_LOW=[(.016,.1005),(.030,.1028),(.050,.1045),(.072,.1052),(.092,.1040),(.105,.1005),(.112,.0950)]
BROW_UP=[(.016,.1065),(.031,.1110),(.050,.1138),(.072,.1145),(.092,.1128),(.105,.1075),(.112,.0962)]
MOUTH=[(-.026,.0065),(-.012,.0035),(0,.0025),(.014,.0045),(.026,.0090),(.036,.0165)]
MOUTH_W=[.0007,.0011,.0013,.0013,.0011,.0005]

def _smooth2(pts,samples=4):return [(p[0],p[1]) for p in catmull([(x,y,0.) for x,y in pts],samples)]

def _band(center,widths,samples=4):
    """Lower / upper edges of a band around a centre line (x, y) with half-widths, both smoothed."""
    c=catmull([(x,y,w) for (x,y),w in zip(center,widths)],samples);lo=[];up=[]
    for i,p in enumerate(c):
        a=c[max(0,i-1)];b=c[min(len(c)-1,i+1)];t=unit((b[0]-a[0],b[1]-a[1],0.));nx,ny=-t[1],t[0]
        lo.append((p[0]-nx*p[2],p[1]-ny*p[2]));up.append((p[0]+nx*p[2],p[1]+ny*p[2]))
    return lo,up

def face(a,surface):
    """Eyes, brows and mouth as decals on the skin (front offsets in mm: whites 0.8, iris ring 1.15, iris 1.5,
    pupil 1.85, glint 2.2, lower lash 2.0, upper lid 2.6, brow 1.2, mouth 1.0; every back face 1 mm inside)."""
    mm=.001;back=1*mm
    for s in (-1,1):
        X=lambda pts:[(s*x,y) for x,y in pts]
        almond=X(_smooth2(ALMOND+[ALMOND[0]],4)[:-1]);c=(s*IRIS_C[0],IRIS_C[1])
        a.put('head',star_decal((s*.064,.084),almond,'heroEyeWhite',surface,.8*mm,back),
              star_decal(c,circle(c,RING_R,24),'heroInk',surface,1.15*mm,back,clip=almond),
              star_decal(c,circle(c,IRIS_R,24),'heroIris',surface,1.5*mm,back,clip=almond),
              star_decal(c,circle(c,PUPIL_R,16),'heroInk',surface,1.85*mm,back,clip=almond),
              star_decal((s*GLINT_C[0],GLINT_C[1]),circle((s*GLINT_C[0],GLINT_C[1]),GLINT_R,12),'heroEyeWhite',surface,2.2*mm,back))
        lo,up=_band(LASH_LOW,LASH_W);a.put('head',strip_decal(X(lo),X(up),'heroInk',surface,2.0*mm,back))
        a.put('head',strip_decal(X(_smooth2(LID_LOW)),X(_smooth2(LID_UP)),'heroInk',surface,2.6*mm,back),
              strip_decal(X(_smooth2(BROW_LOW)),X(_smooth2(BROW_UP)),'heroInk',surface,1.2*mm,back))
    lo,up=_band(MOUTH,MOUTH_W);a.put('head',strip_decal(lo,up,'heroInk',surface,1.0*mm,back))

EYE_ZONES=[ALMOND+LID_UP[::-1]]  # what must stay clear of hair (left eye; mirrored for the right)

# --- Checks ------------------------------------------------------------------------------------------------------------
def _inside2(p,poly):
    c=False
    for i in range(len(poly)):
        a=poly[i];b=poly[i-1]
        if (a[1]>p[1])!=(b[1]>p[1]) and p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]:c=not c
    return c

def _hull2(pts):
    pts=sorted(set(pts))
    def half(seq):
        h=[]
        for p in seq:
            while len(h)>=2 and (h[-1][0]-h[-2][0])*(p[1]-h[-2][1])-(h[-1][1]-h[-2][1])*(p[0]-h[-2][0])<=0:h.pop()
            h.append(p)
        return h
    lo=half(pts);up=half(pts[::-1]);return lo[:-1]+up[:-1]

def _view(p,az,el):
    """(x', y', depth toward the camera) seen from a camera at azimuth az (0 = front, 90 = the character's left)
    and elevation el, looking at the head."""
    a=math.radians(az);e=math.radians(el)
    x=p[0]*math.cos(a)-p[2]*math.sin(a);z=p[0]*math.sin(a)+p[2]*math.cos(a)
    y=p[1]*math.cos(e)-z*math.sin(e);z2=p[1]*math.sin(e)+z*math.cos(e)
    return x,y,z2

EYE_VIEWS=[(0,0),(30,0),(-30,0),(45,0),(-45,0),(0,25),(30,25),(-30,25),(0,-14)]

def check_hair(locks,surface):
    bad=[]
    eyes=[]
    for s in (-1,1):
        for zone in EYE_ZONES:eyes.append([(s*x,y,surface(s*x,y)) for x,y in zone])
    for lk in locks:
        d=unit(sub(lk.path[0],CENTER));az,pol=_azpol(d);depth=envelope(d)-math.dist(lk.path[0],CENTER)
        if depth<.010:bad.append(f'{lk.name}: root only {depth*1000:.1f} mm into the mass')
        if mass_offset(az,pol)<.018:bad.append(f'{lk.name}: root where the mass is thin')
        ratio=bend_ratio(lk.path,lk.radii)
        if ratio<1.5:bad.append(f'{lk.name}: bends at {ratio:.2f} lock radii (needs 1.5)')
        for p,r in zip(lk.path,lk.radii):
            d=unit(sub(p,CENTER));gap=math.dist(p,CENTER)-skull_r(d)-max(0.,mass_offset(*_azpol(d)))-r
            if gap>.045:bad.append(f'{lk.name}: {gap*1000:.0f} mm off the head at y {p[1]:.3f}');break
        for az,el in EYE_VIEWS:
            for eye in eyes:
                poly=_hull2([_view(q,az,el)[:2] for q in eye]);front=max(_view(q,az,el)[2] for q in eye)
                if any(_view(p,az,el)[2]>front-.002 and _inside2(_view(p,az,el)[:2],poly) for p in lk.path):
                    bad.append(f'{lk.name}: in front of an eye seen from az {az} el {el}');break
    return bad

def head(a):
    skull=loft(SKULL,'heroSkin',40,SKULL_POWER)
    surface=SurfaceZ(skull)
    a.put('head',loft([(-.105,.048,.047),(-.016,.053,.049),(.018,.055,.05)],'heroSkin',20),skull)
    for s in (-1,1):a.put('head',ellipsoid((s*.134,.079,-.002),(.022,.039,.025),'heroSkin',12,8))
    a.put('head',loft([(.031,.009,.009,0,.118),(.043,.014,.014,0,.123),(.069,.008,.012,0,.115),(.093,.006,.007,0,.107)],'heroSkin',16))
    face(a,surface)
    locks=hair_locks();bad=check_hair(locks,surface)
    if bad and STRICT:raise ValueError('hair check failed:\n  '+'\n  '.join(bad))
    for line in bad:print('  hair check:',line)
    a.put('head',hair_mass())
    for lk in locks:a.put('head',*lk.meshes())
    return locks
