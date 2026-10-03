"""The hero's head (node 'head'): skull, ears, nose, the face decals and the hair (playtest 2: decision 5a, the
hair rewrite, and the half-lidded eyes the user liked).

Head-node coordinates, metres: X = the character's left, Y up, Z front. The skull is a loft with the nose as a soft
bump of its surface; every face detail is a thin closed decal laid onto it (the game draws no ink outline on
heroEyeWhite / heroIris / heroInk); the hair is one closed mass 20-32 mm off the skull plus 33 round tapering locks
rooted inside it. The build checks the hair (check_hair, check_nape): locks rooted at least 10 mm into the mass, bends of
at least 1.5 lock radii, nothing hanging off the head before its tip lifts, no lock (its whole width) in front of an eye
from the front, 3/4, side, low or high views, no tip pointing within 30 degrees of the game camera behind the hero, and
no bare skin on the back of the head or neck above the collar seen from behind (an ID render of the head).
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
HAIRLINE=[(0,61),(25,65),(50,78),(68,88),(90,93),(110,110),(128,128),(150,138),(180,148)]
# Mass thickness off the skull well above the hairline (front, temples, over the ears, the back of the head).
THICK=[(0,.022),(60,.023),(90,.026),(130,.030),(180,.032)]
EDGE=.012     # thickness where the mass meets the hairline
TAPER=20.     # degrees above the hairline over which it thins to EDGE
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

# The hair sits on a smooth dome: the smoothed skull, merged (a smooth maximum) with an ellipsoid round the cranium.
DOME=(.136,.134,.113)

def dome_r(d):return 1/math.sqrt((d[0]/DOME[0])**2+(d[1]/DOME[1])**2+(d[2]/DOME[2])**2)

def base_r(d,w=.008):
    a=head_r(d);b=dome_r(d);return (a+b+math.sqrt((a-b)**2+w*w))/2

def outer_r(d,off):
    """Radius of a point `off` above the hair base along d: on the dome where the mass is thick, easing back onto
    the bare skull where it thins out and tucks into the skin at the hairline."""
    w=_smooth(off/EDGE);sk=skull_r(d);return sk+w*(base_r(d)-sk)+off

def envelope(d):
    """Distance from CENTER to the outside of the head along d: the hair mass where it covers, else the skin."""
    az,pol=_azpol(d);return outer_r(d,max(0.,mass_offset(az,pol)))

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
            d=dirv(az,pol);row.append(add(CENTER,mul(d,outer_r(d,mass_offset(az,pol)) if h is None else skull_r(d)+h)))
        pts.append(row)
    return rings_mesh(pts,mat)

def _smooth(u):u=max(0.,min(1.,u));return u*u*(3-2*u)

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

def via_dirs(points,steps=24):
    """Directions through (az, pol) waypoints (a smooth curve over the head), `steps` + 1 of them evenly spaced."""
    dense=[unit(p) for p in catmull([dirv(az,pol) for az,pol in points],12)]
    return [unit(p) for p in resample(dense,steps+1)]

def arc(p,t0,t1,dist,steps=12):
    """Points along a circular arc of length `dist` from p, its tangent turning from t0 to t1."""
    ang=math.acos(max(-1.,min(1.,dot(t0,t1))));out=[p]
    if ang<1e-6:return out+[add(p,mul(t0,dist*k/steps)) for k in range(1,steps+1)]
    n=unit(sub(t1,mul(t0,dot(t0,t1))));R=dist/ang
    for k in range(1,steps+1):
        a=ang*k/steps;out.append(add(p,add(mul(t0,R*math.sin(a)),mul(n,R*(1-math.cos(a))))))
    return out

class Lock:
    """A round tapering lock: rooted `root` m inside the hair mass, lying `lie` m above the envelope (its centre
    line), lifting off by `lift` m at the tip from `rise` of its length on (the spike); `tip`: the share of its
    length in the tip colour. The path walks from (az, pol) at `heading` for `dist` m, or runs through `via`.
    `aim` = (az, pol) of a world direction: from `rise` on, the lock leaves the head on a circular arc that turns it
    to point there (upright crest spikes), instead of lifting by `lift`."""
    def __init__(self,name,az,pol,heading,dist,r,lift=0.,curl=0.,rise=.5,lie=.004,root=.014,flatten=.8,tip=None,
                 spacing=.0115,via=None,aim=None):
        self.name=name;self.r=r;self.flatten=flatten;self.tip=tip;self.rise=rise
        dirs=via_dirs(via) if via else walk(az,pol,heading,dist,curl)
        rough=[add(CENTER,mul(d,envelope(d))) for d in dirs];L=length(rough);pts=[]
        dive=min(.055,.4*L)/L  # the share of the length over which the root rises out of the mass (gently)
        for i,d in enumerate(dirs):
            s=i/(len(dirs)-1);u=min(1.,s/dive)
            if aim and s>rise+1e-9:break
            dh=-root+(root+lie)*(1-(1-u)**2)+lift*max(0.,(s-rise)/(1-rise))**2
            pts.append(add(CENTER,mul(d,envelope(d)+dh)))
        if aim:pts+=arc(pts[-1],unit(sub(pts[-1],pts[-2])),dirv(*aim),L*(1-rise))[1:]
        dense=catmull(pts,4);count=max(8,int(length(dense)/spacing)+2)
        # an aimed tip's arc is left as it is (relaxing it would turn the tip back toward the head)
        self.path=relax(resample(dense,count),keep=.12 if aim else .3,end=rise if aim else 1.);self.radii=lock_radii(r,count)
    def meshes(self,mat='heroHair',tipmat='heroHairTip'):
        n=12 if self.r>=.03 else 10
        up=unit(sub(self.path[0],CENTER));T,N=transport(self.path,up)
        if not self.tip:return [tube(self.path,self.radii,mat,n,self.flatten,frames=(T,N))]
        # the last `tip` share in the tip colour: the body ends in a flat cap 0.5 mm past its last ring, the tip grows
        # out of it from one ring further back, 7% thinner (two closed shells, no coplanar faces)
        k=int(len(self.path)*(1-self.tip));end=add(self.path[k],mul(T[k],.0005))
        body=tube(self.path[:k+1]+[end],self.radii[:k+1]+[0.],mat,n,self.flatten,frames=(T[:k+1]+[T[k]],N[:k+1]+[N[k]]))
        j=k-1;tip=tube(self.path[j:],[x*.93 for x in self.radii[j:]],tipmat,n,self.flatten,frames=(T[j:],N[j:]))
        return [body,tip]

def relax(path,rounds=24,k=.5,keep=.3,end=1.):
    """Laplacian smoothing with the root held: spreads the sharp turns the path picks up from the head (the
    hairline bevel, the root's dive) over a longer stretch, so no lock bends tighter than 1.5 of its radii. It fades
    out over the last `keep` of the length, so a tip keeps the direction it was aimed in."""
    p=list(path);n=len(p)-1
    w=[k*max(0.,min(1.,(end-i/n)/keep)) for i in range(n+1)]
    for _ in range(rounds):
        p=[p[0]]+[add(p[i],mul(sub(lerp(p[i-1],p[i+1],.5),p[i]),w[i])) for i in range(1,n)]+[p[-1]]
    return resample(p,len(p))

def lock_radii(r,count,root=.9):
    out=[]
    for i in range(count):
        s=i/(count-1)
        if s<.2:out.append(r*(root+(1-root)*_smooth(s/.2)))
        else:out.append(r*max(.04,1-(s-.2)/.8)**.9)
    return out

def hair_locks():
    L=[]
    # Crest (top layer): the front swept up and back over the top, the tips rising nearly upright and fanning out:
    # the spiky read from the front; from behind they stand up instead of pointing at the camera.
    for name,az,pol,hd,dist,r,rise,aim in (('crestR2',-52,58,-18,.16,.033,.42,(-74,24)),('crestR1',-24,54,-8,.165,.036,.40,(-95,14)),
                                          ('crestC',2,52,0,.225,.042,.40,(170,12)),('crestL1',28,54,9,.20,.039,.40,(92,15)),
                                          ('crestL2',57,58,20,.15,.033,.42,(76,22))):
        L.append(Lock(name,az,pol,hd,dist,r,rise=rise,flatten=.72,aim=aim))
    # Crest under layer: shorter spikes between the big ones; temple spikes up and out at its sides.
    for name,az,pol,hd,dist,r,aim in (('crestR3',-36,46,-10,.125,.031,(-95,12)),('crestL3',43,46,12,.13,.031,(95,12))):
        L.append(Lock(name,az,pol,hd,dist,r,rise=.36,flatten=.75,aim=aim))
    for s,side in ((-1,'R'),(1,'L')):
        L.append(Lock('temple'+side,82*s,62,30*s,.13,.029,rise=.45,flatten=.75,aim=(70*s,28)))
    # One fringe lock falling diagonally over the forehead to the right, its tip above the right brow.
    L.append(Lock('fringe',0,0,0,0,.028,.004,rise=.92,lie=.006,flatten=.72,via=[(-2,46),(-18,57),(-35,69),(-47,80)]))
    # Back: every lock grows from the crown (no roots showing mid-back) and fans down; the long under layer reaches
    # the nape, the shorter top layer covers its roots. The tips flick out: down and out, never at the camera.
    for name,az,pol,hd,dist,r,lift in (('backL3',108,26,208,.25,.030,.07),('backL2',130,20,196,.28,.032,.064),
                                       ('backL1',155,16,186,.30,.033,.056),('backC',180,14,180,.31,.034,.05),
                                       ('backR1',205,16,174,.29,.033,.056),('backR2',230,20,164,.28,.032,.064),
                                       ('backR3',252,26,152,.25,.030,.07)):
        L.append(Lock(name,az,pol,hd,dist,r,lift,rise=.66,flatten=.75))
    for name,az,pol,hd,dist,r in (('crownL',142,8,190,.20,.036),('crownC',180,4,180,.21,.037),('crownR',218,8,170,.20,.036)):
        L.append(Lock(name,az,pol,hd,dist,r,.05,rise=.6,flatten=.75))
    # Nape (under layer): locks from under the back layer down the neck into the collar's top, and one behind each
    # ear, so no bare neck shows between the back locks.
    for name,az,hd,dist in (('napeL3',145,194,.11),('napeL2',159,188,.12),('napeL1',173,182,.125),
                            ('napeR1',187,178,.125),('napeR2',201,172,.12),('napeR3',215,166,.11)):
        L.append(Lock(name,az,118,hd,dist,.028,.014,rise=.62,flatten=.75))
    for s,side in ((-1,'R'),(1,'L')):
        L.append(Lock('nape'+side+'ear',113*s,98,180-4*s,.14,.032,.018,rise=.62,flatten=.75))
    # Sides: down over and behind the ears, flaring out at the tips.
    for s,side in ((-1,'R'),(1,'L')):
        L.append(Lock('side'+side+'1',94*s,36,180,.13,.029,.045,rise=.52))
        L.append(Lock('side'+side+'2',122*s,38,180-14*s,.14,.029,.055,rise=.55))
    # The long lock: from the left temple down past the eye and the ear's front, then in along the cheek to the jaw,
    # hugging it; its last third ember red.
    L.append(Lock('long',0,0,0,0,.031,lift=.0,rise=.95,lie=.004,tip=.36,flatten=.75,
                  via=[(56,40),(67,62),(76,86),(77,106),(76,124),(73,141)]))
    return L

# --- Face ------------------------------------------------------------------------------------------------------------
# Left eye (x > 0); the right one is its mirror. Front view (x, y): the visible opening is the almond under the lid.
ALMOND=[(.031,.0835),(.040,.0905),(.053,.0935),(.068,.0945),(.082,.0935),(.093,.0905),(.0995,.0865),
        (.0935,.0815),(.081,.0780),(.066,.0738),(.051,.0750),(.040,.0795)]
IRIS_C=(.0645,.0825);IRIS_R=.0108;RING_R=.0132;PUPIL_R=.0060;GLINT_C=(.0697,.0848);GLINT_R=.0031
LID_LOW=[(.027,.0828),(.036,.0864),(.050,.0887),(.066,.0892),(.081,.0870),(.093,.0836),(.1015,.0812),(.1090,.0800)]
LID_UP=[(.027,.0848),(.035,.0918),(.049,.0972),(.066,.0995),(.082,.0990),(.095,.0968),(.104,.0930),(.1100,.0828)]
LASH_LOW=[(.056,.0732),(.068,.0733),(.081,.0767),(.092,.0810),(.0985,.0838)]
LASH_W=[.0003,.0007,.0008,.0006,.0002]
BROW_LOW=[(.017,.0975),(.030,.0995),(.048,.1010),(.066,.1015),(.082,.1000),(.095,.0975),(.106,.0932),(.114,.0878)]
BROW_UP=[(.017,.1030),(.030,.1075),(.048,.1112),(.066,.1130),(.082,.1125),(.095,.1100),(.106,.1052),(.114,.0905)]
MOUTH=[(-.026,.0065),(-.012,.0035),(0,.0025),(.014,.0045),(.026,.0090),(.036,.0165)]
MOUTH_W=[.0007,.0011,.0013,.0013,.0011,.0005]
NOSE=[(-.0055,.0300),(-.0010,.0272),(.0040,.0270),(.0075,.0290)]  # the shadow under the nose tip
NOSE_W=[.0003,.0007,.0007,.0003]

def _smooth2(pts,samples=4):return [(p[0],p[1]) for p in catmull([(x,y,0.) for x,y in pts],samples)]

def _band(center,widths,samples=4):
    """Lower / upper edges of a band around a centre line (x, y) with half-widths, both smoothed."""
    c=catmull([(x,y,w) for (x,y),w in zip(center,widths)],samples);lo=[];up=[]
    for i,p in enumerate(c):
        a=c[max(0,i-1)];b=c[min(len(c)-1,i+1)];t=unit((b[0]-a[0],b[1]-a[1],0.));nx,ny=-t[1],t[0]
        lo.append((p[0]-nx*p[2],p[1]-ny*p[2]));up.append((p[0]+nx*p[2],p[1]+ny*p[2]))
    return lo,up

def face(a,surface):
    """Eyes, brows, mouth and the nose shadow as decals on the skin. The eye is the half-lidded look the user picked
    (face-before.png): a thick ink upper lid and lash mass merging toward a dark brow at the outer end, little white,
    a dark-ringed iris with a large round pupil and a white glint, a thin lower lash line. Front offsets in mm (kept
    small: from above, a proud lid would slide down over the iris): whites 0.6, iris ring 0.9, iris 1.2, pupil 1.5,
    glint 1.8, lower lash 1.6, upper lid 2.0, brow 1.0, mouth and nose 1.0; every back face 1 mm inside the skin."""
    mm=.001;back=1*mm
    for s in (-1,1):
        X=lambda pts:[(s*x,y) for x,y in pts]
        almond=X(_smooth2(ALMOND+[ALMOND[0]],4)[:-1]);c=(s*IRIS_C[0],IRIS_C[1])
        a.put('head',star_decal((s*.064,.084),almond,'heroEyeWhite',surface,.6*mm,back),
              star_decal(c,circle(c,RING_R,24),'heroInk',surface,.9*mm,back,clip=almond),
              star_decal(c,circle(c,IRIS_R,24),'heroIris',surface,1.2*mm,back,clip=almond),
              star_decal(c,circle(c,PUPIL_R,16),'heroInk',surface,1.5*mm,back,clip=almond),
              star_decal((s*GLINT_C[0],GLINT_C[1]),circle((s*GLINT_C[0],GLINT_C[1]),GLINT_R,12),'heroEyeWhite',surface,1.8*mm,back))
        lo,up=_band(LASH_LOW,LASH_W);a.put('head',strip_decal(X(lo),X(up),'heroInk',surface,1.6*mm,back))
        a.put('head',strip_decal(X(_smooth2(LID_LOW)),X(_smooth2(LID_UP)),'heroInk',surface,2.0*mm,back),
              strip_decal(X(_smooth2(BROW_LOW)),X(_smooth2(BROW_UP)),'heroInk',surface,1.0*mm,back))
    lo,up=_band(MOUTH,MOUTH_W);a.put('head',strip_decal(lo,up,'heroInk',surface,1.0*mm,back))
    lo,up=_band(NOSE,NOSE_W);a.put('head',strip_decal(lo,up,'heroInk',surface,1.0*mm,back))

EYE_ZONES=[ALMOND+LID_UP[::-1]]  # what must stay clear of hair (left eye; mirrored for the right)

# --- Checks ------------------------------------------------------------------------------------------------------------
def _inside2(p,poly):
    c=False
    for i in range(len(poly)):
        a=poly[i];b=poly[i-1]
        if (a[1]>p[1])!=(b[1]>p[1]) and p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]:c=not c
    return c

def _near2(p,poly,r):
    """p inside the polygon or within r of its outline."""
    if _inside2(p,poly):return True
    for i in range(len(poly)):
        a=poly[i-1];b=poly[i];ex,ey=b[0]-a[0],b[1]-a[1];L=ex*ex+ey*ey
        t=max(0.,min(1.,((p[0]-a[0])*ex+(p[1]-a[1])*ey)/L)) if L>1e-18 else 0.
        if math.hypot(p[0]-a[0]-t*ex,p[1]-a[1]-t*ey)<r:return True
    return False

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

# Views an eye must stay clear in: front, 3/4, the sides, from above and from below (an eye turned away is skipped).
EYE_VIEWS=[(az,0) for az in (0,30,-30,45,-45,60,-60,75,-75,90,-90)]+\
          [(az,el) for az in (0,30,-30,45,-45) for el in (25,45,-14,-30)]
# The game camera's usual places (behind, from level to 35 degrees above; it rests at 17) and the turntable's 3/4-back
# views from 45 degrees above: no tip may point within END_ON degrees of one.
BACK_VIEWS=[(az,el) for az in (120,135,150,165,180,195,210,225,240) for el in (0,10,17,25,35)]+[(135,45),(225,45)]
END_ON=30.

def check_hair(locks,surface):
    bad=[]
    eyes=[]
    for s in (-1,1):
        for zone in EYE_ZONES:eyes.append([(s*x,y,surface(s*x,y)) for x,y in zone])
    def facing(eye,az,el):
        c=unit(sub(tuple(sum(q[k] for q in eye)/len(eye) for k in range(3)),CENTER))
        cam=(math.sin(math.radians(az))*math.cos(math.radians(el)),math.sin(math.radians(el)),math.cos(math.radians(az))*math.cos(math.radians(el)))
        return dot(c,cam)>.15
    for lk in locks:
        d=unit(sub(lk.path[0],CENTER));az,pol=_azpol(d);depth=envelope(d)-math.dist(lk.path[0],CENTER)
        if depth<.010:bad.append(f'{lk.name}: root only {depth*1000:.1f} mm into the mass')
        if mass_offset(az,pol)<.012:bad.append(f'{lk.name}: root outside the hair mass')
        ratio=bend_ratio(lk.path,lk.radii)
        if ratio<1.5:bad.append(f'{lk.name}: bends at {ratio:.2f} lock radii (needs 1.5)')
        # nothing hangs off the head: the lock's underside touches the head until its tip starts to lift
        for i,(p,r) in enumerate(zip(lk.path,lk.radii)):
            if i>lk.rise*(len(lk.path)-1):break
            d=unit(sub(p,CENTER));gap=math.dist(p,CENTER)-envelope(d)-r*lk.flatten
            if gap>.004:bad.append(f'{lk.name}: {gap*1000:.0f} mm off the head at y {p[1]:.3f}');break
        # no spike seen end-on from behind / above (a tip pointing at the camera reads as an ink oval)
        tipdir=unit(sub(lk.path[-1],lk.path[max(0,len(lk.path)-4)]))
        for az,el in BACK_VIEWS:
            cam=(math.sin(math.radians(az))*math.cos(math.radians(el)),math.sin(math.radians(el)),math.cos(math.radians(az))*math.cos(math.radians(el)))
            ang=math.degrees(math.acos(max(-1.,min(1.,dot(tipdir,cam)))))
            if ang<END_ON:bad.append(f'{lk.name}: tip {ang:.0f} deg from end-on seen from az {az} el {el}');break
        for az,el in EYE_VIEWS:
            for eye in [e for e in eyes if facing(e,az,el)]:
                poly=_hull2([_view(q,az,el)[:2] for q in eye]);front=max(_view(q,az,el)[2] for q in eye)
                # the lock's whole width counts, not only its centre line
                if any(_view(p,az,el)[2]>front-.002 and _near2(_view(p,az,el)[:2],poly,r) for p,r in zip(lk.path,lk.radii)):
                    bad.append(f'{lk.name}: in front of an eye seen from az {az} el {el}');break
    return bad

def _raster(parts,az,el,px=.004,box=(-.22,.22,-.16,.36)):
    """Orthographic ID render seen from (az, el): per pixel (class, head-local y, z) of the nearest surface of
    `parts` (mesh, class); rows run bottom to top."""
    W=int((box[1]-box[0])/px);H=int((box[3]-box[2])/px)
    dep=[[-9.]*W for _ in range(H)];out=[[None]*W for _ in range(H)]
    for mesh,c in parts:
        P=[_view(v,az,el) for v in mesh.v]
        for f in mesh.f:
            (x0,y0,z0),(x1,y1,z1),(x2,y2,z2)=(P[i] for i in f)
            den=(y1-y2)*(x0-x2)+(x2-x1)*(y0-y2)
            if abs(den)<1e-14:continue
            i0=max(0,math.ceil((min(x0,x1,x2)-box[0])/px-.5));i1=min(W-1,math.floor((max(x0,x1,x2)-box[0])/px-.5))
            j0=max(0,math.ceil((min(y0,y1,y2)-box[2])/px-.5));j1=min(H-1,math.floor((max(y0,y1,y2)-box[2])/px-.5))
            va,vb,vc=(mesh.v[i] for i in f)
            for j in range(j0,j1+1):
                Y=box[2]+(j+.5)*px
                for i in range(i0,i1+1):
                    X=box[0]+(i+.5)*px
                    l0=((y1-y2)*(X-x2)+(x2-x1)*(Y-y2))/den;l1=((y2-y0)*(X-x2)+(x0-x2)*(Y-y2))/den;l2=1-l0-l1
                    if l0<0 or l1<0 or l2<0:continue
                    z=l0*z0+l1*z1+l2*z2
                    if z>dep[j][i]:dep[j][i]=z;out[j][i]=(c,l0*va[1]+l1*vb[1]+l2*vc[1],l0*va[2]+l1*vb[2]+l2*vc[2])
    return out

# Back and 3/4-back views (az 180 = behind) where no skin may show through the back hair.
NAPE_VIEWS=[(az,el) for az in (150,165,180,195,210) for el in (0,17)]+[(135,0),(225,0)]
NAPE_MAX=.004  # share of the hair's pixels
NAPE_Z=-.02    # the back of the head and neck: behind the ears
COLLAR_Y=-.03  # head-local height of the coat collar's back edge (torso y 0.685)

def check_nape(skin,ears,hair):
    """Bare skin on the back of the head or neck above the collar, seen from behind: gaps between the back locks
    and a nape the hair does not reach (the ears are their own class and may show)."""
    bad=[];NAPE_STATS.clear()
    parts=[(m,'skin') for m in skin]+[(m,'ear') for m in ears]+[(m,'hair') for m in hair]
    for az,el in NAPE_VIEWS:
        img=_raster(parts,az,el);gap=0;hp=0
        for row in img:
            for q in row:
                if not q:continue
                if q[0]=='hair':hp+=1
                elif q[0]=='skin' and q[2]<NAPE_Z and q[1]>COLLAR_Y:gap+=1
        NAPE_STATS[(az,el)]=(gap,hp)
        if hp and gap/hp>NAPE_MAX:bad.append(f'skin shows through the back hair from az {az} el {el}: {gap} px ({100*gap/hp:.1f}% of the hair)')
    return bad
NAPE_STATS={}

def _skull_angles():
    """Ring angles (0 = +X, 90 = front): 9 degree steps round the head, and at the front the angles whose points
    lie every 4-14 mm across the face (the superellipse crowds them apart there), so the nose is a smooth bump."""
    front=[.004,.008,.012,.016,.021,.027,.034,.042,.051,.061]
    d=[math.degrees(math.acos(min(1.,(x/.125)**(1/SKULL_POWER)))) for x in front]  # angle of each x
    side=sorted(set([180-a for a in d]+d+[90.]))
    rest=[9.*k for k in range(40) if 9*k<min(side)-4 or 9*k>max(side)+4]
    return sorted(side+rest)

def nose(p):
    """The nose as a soft bump of the skull surface (no separate shell: the ink hull of a small shell pops out as a
    line down the cheek at 3/4 views): flanks under 35 degrees, a 6.5 mm tip at y 0.038 and a fading bridge."""
    x,y,z=p
    if z<.05:return p
    if y<.026 or y>.088:return p
    if y<.038:h=.0065*_smooth((y-.026)/.012)
    else:h=.0065-.0050*_smooth((y-.038)/.034)-.0015*_smooth((y-.072)/.016)
    return (x,y,z+max(0.,h)*math.exp(-(x/.0085)**2))

def skull_mesh(mat='heroSkin'):
    angles=[math.radians(t) for t in _skull_angles()]
    profiles=list(SKULL)
    for y in (.020,.028,.034,.038,.050,.058,.066,.074,.082):  # extra rings through the nose (same shape)
        sec=_section(y);profiles.append((y,)+sec)
    profiles.sort()
    E=SKULL_POWER;rings=[]
    for y,rx,rz,cx,cz in profiles:
        rings.append([nose((cx+rx*math.copysign(abs(math.cos(t))**E,math.cos(t)),y,cz+rz*math.copysign(abs(math.sin(t))**E,math.sin(t)))) for t in angles])
    return rings_mesh(rings,mat)

def head(a):
    skull=skull_mesh();neck=loft([(-.105,.048,.047),(-.016,.053,.049),(.018,.055,.05)],'heroSkin',20)
    ears=[ellipsoid((s*.134,.079,-.002),(.022,.039,.025),'heroSkin',12,8) for s in (-1,1)]
    surface=SurfaceZ(skull)
    a.put('head',neck,skull,*ears)
    face(a,surface)
    locks=hair_locks();hair=[hair_mass()]+[m for lk in locks for m in lk.meshes()]
    bad=check_hair(locks,surface)+check_nape([skull,neck],ears,hair)
    if bad and STRICT:raise ValueError('hair check failed:\n  '+'\n  '.join(bad))
    for line in bad:print('  hair check:',line)
    a.put('head',*hair)
    return locks
