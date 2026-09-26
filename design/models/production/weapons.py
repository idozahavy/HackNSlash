"""Original weapon silhouettes; grip origins and all flash/trail anchors stay exact."""
from meshlib import *

def wraps(a,node,y0,y1,r,mat,count=7,n=12,cz=0):
    for i in range(count):
        y=y0+(y1-y0)*(i+.5)/count
        a.put(node,torus((0,y,cz),r,.004,mat,n=n,m=4))

def curve2(points,steps=3):
    result=[]
    for i in range(len(points)-1):
        p0=points[max(0,i-1)];p1=points[i];p2=points[i+1];p3=points[min(len(points)-1,i+2)]
        for j in range(steps):
            t=j/steps
            result.append(tuple(.5*(2*p1[k]+(-p0[k]+p2[k])*t+(2*p0[k]-5*p1[k]+4*p2[k]-p3[k])*t*t+(-p0[k]+3*p1[k]-3*p2[k]+p3[k])*t*t*t) for k in range(2)))
    return result+[points[-1]]

def blade(a):
    a.put('sword',loft([(-.135,.024,.025),(-.115,.029,.028),(.101,.029,.027),(.12,.022,.022)],'leather',16),
          loft([(.108,.026,.026),(.137,.043,.03),(.173,.026,.025),(.186,.006,.009)],'trim',12))
    wraps(a,'sword',-.115,.1,.029,'darkMetal',9,12)
    # A real concave crescent guard, and a notched blade with a closed bevel.
    guard=[(-.199,-.085),(-.199,-.151),(-.166,-.209),(-.112,-.225),(-.119,-.185),(-.074,-.16),
           (0,-.201),(.074,-.16),(.119,-.185),(.112,-.225),(.166,-.209),(.199,-.151),(.199,-.085),
           (.172,-.137),(.12,-.146),(.067,-.129),(0,-.104),(-.067,-.129),(-.12,-.146),(-.172,-.137)]
    a.put('sword',plate(guard,.060,'darkMetal'),plate([(-.024,-.137),(0,-.114),(.024,-.137),(0,-.172)],.018,'trim',.037))
    edge=[(-.075,-.177),(.075,-.177),(.075,-.248),(.053,-.273),(.075,-.304),(.075,-.335),(.055,-.362),
          (.075,-.395),(.073,-1.195),(.054,-1.303),(0,-1.415),(-.054,-1.303),(-.073,-1.195)]
    a.put('sword',plate(edge,.045,'metal',bevel=.13))
    for z in (-.024,.024):
        a.put('sword',plate([(-.014,-.204),(.014,-.204),(.014,-1.218),(0,-1.29),(-.014,-1.218)],.006,'darkMetal',z))
    for s in (-1,1):
        points=[(s*.068,-.40,0),(s*.067,-1.19,0),(s*.047,-1.302,0),(0,-1.407,0)]
        a.put('sword',sweep(points,[.007,.007,.006,.002],'glow',6))
    # The scabbard is a separate root. Its hollow mouth and closed tip surround the blade.
    a.put('scabbard',hollow_y([(-1.35,.068,.044),(-1.28,.096,.044),(-.19,.106,.044),(-.158,.108,.045)],.014,'leather',16,.54),
          loft([(-1.46,.012,.021),(-1.40,.05,.037),(-1.31,.096,.046)],'trim',16,.65),
          hollow_y([(-.24,.113,.049),(-.168,.113,.049)],.018,'trim',16,.54))
    for y in (-.54,-1.05):a.put('scabbard',hollow_y([(y-.027,.108,.048),(y+.027,.108,.048)],.018,'darkMetal',16,.55))

def gauntlets(a):
    for s,nd in ((-1,'gauntletR'),(1,'gauntletL')):
        a.put(nd,hollow_y([(-.126,.099,.114,.01),(-.083,.11,.12,.01),(.06,.096,.101,.01)],.025,'leather',12,.58),
              hollow_y([(.045,.086,.092),(.184,.123,.119),(.232,.126,.12)],.026,'darkMetal',12,.62),
              plate([(-.102,-.121),(.102,-.121),(.096,-.037),(.067,.055),(-.067,.055),(-.096,-.037)],.035,'darkMetal',.124),
              plate([(-.030,-.102),(0,-.151),(.030,-.102),(.024,.034),(0,.076),(-.024,.034)],.028,'darkMetal',.146),
              box((0,-.155,.075),(.203,.027,.035),'glow'),
              ellipsoid((s*.105,-.046,.038),(.038,.072,.044),'darkMetal',10,6))
        for x in (-.079,.079):
            for y in (-.081,.184):a.put(nd,ellipsoid((x,y,.126),(.01,.012,.007),'trim',8,5))
        for x in (-.075,-.025,.025,.075):a.put(nd,box((x,-.143,.032),(.044,.061,.086),'darkMetal'))

def whip(a):
    nd='whipHandle'
    a.put(nd,loft([(-.263,.029,.029),(-.22,.031,.031),(.081,.036,.036),(.102,.032,.032)],'leather',12),
          loft([(.085,.038,.038),(.104,.047,.047),(.136,.044,.044),(.162,.025,.025)],'trim',12),
          hollow_y([(-.317,.060,.060),(-.301,.059,.059),(-.26,.038,.038),(-.246,.037,.037)],.019,'darkMetal',16),
          torus((0,-.295,0),.053,.006,'glow',n=16,m=4),
          torus((0,.081,0),.038,.006,'trim',n=12,m=4))
    # Geometric braid: two crossing continuous strands, coarse enough to read in play.
    for phase in (0,):
        for direction in (-1,1):
            points=[]
            for i in range(43):
                t=i/42;y=-.238+.308*t;r=.036+.004*t;theta=phase+direction*t*PI*7
                points.append((r*math.cos(theta),y,r*math.sin(theta)))
            a.put(nd,sweep(points,[.0045]*len(points),'leather',3))

def scythe(a):
    nd='scythe'
    a.put(nd,loft([(-1.75,.031,.031),(-1.68,.032,.032),(.436,.031,.031),(.46,.026,.026)],'wood',16),
          loft([(.416,.037,.037),(.465,.047,.040),(.49,.024,.024)],'trim',12),
          loft([(-1.79,.065,.048),(-1.71,.082,.052),(-1.595,.05,.049)],'darkMetal',16))
    for y in (-.15,.28):
        a.put(nd,hollow_y([(y,.038,.038),(y+.15,.038,.038)],.009,'trim',12))
        wraps(a,nd,y,y+.15,.038,'wood',5,12)
    outer=[(.055,-1.735),(-.09,-1.814),(-.28,-1.9),(-.46,-1.876),(-.66,-1.782),(-.84,-1.61),(-1.055,-1.325)]
    inner=[(-.916,-1.457),(-.71,-1.602),(-.51,-1.656),(-.35,-1.667),(-.19,-1.617),(-.08,-1.572),(.042,-1.615)]
    outer_curve=curve2(outer);inner_curve=curve2([outer[-1]]+inner)
    a.put(nd,plate(outer_curve+inner_curve[1:],.05,'metal',bevel=.06),
          plate([(.047,-1.722),(-.10,-1.787),(-.28,-1.88),(-.40,-1.864),(-.33,-1.803),(-.165,-1.724),(-.064,-1.649),(.055,-1.627)],.013,'darkMetal',.031),
          ellipsoid((-.045,-1.723,.049),(.037,.037,.012),'trim',12,6))
    edge=[(x,y-.002,.001) for x,y in inner_curve[:-3]]
    a.put(nd,sweep(edge,[.002]+[.007]*(len(edge)-2)+[.004],'glow',6))

def pistol(a):
    nd='pistol'
    a.put(nd,box((0,.018,-.030),(.048,.114,.137),'leather'),
          box((0,-.159,.047),(.072,.337,.087),'darkMetal'),
          box((0,-.14,.005),(.062,.24,.034),'darkMetal'),
          hollow_y([(-.37,.031,.031,.052),(-.345,.034,.034,.052),(-.30,.029,.029,.052)],.01,'metal',16),
          box((0,-.286,.100),(.015,.028,.020),'metal'),
          box((0,-.007,.100),(.041,.024,.019),'darkMetal'))
    for s in (-1,1):
        a.put(nd,box((s*.038,-.17,.054),(.012,.215,.012),'glow'))
        for y in (-.045,-.070,-.095):a.put(nd,box((s*.038,y,.026),(.011,.008,.023),'metal'))
    # Trigger guard is a closed swept loop below the barrel, with an open center.
    pts=[(0,-.018,-.004),(0,-.072,-.055),(0,-.129,-.046),(0,-.144,.007)]
    a.put(nd,sweep(pts,[.009]*4,'darkMetal',8),rod((0,-.043,.002),(0,-.063,-.033),.008,'metal',8))

def shotgun(a):
    nd='shotgun'
    a.put(nd,box((0,.007,.105),(.10,.284,.14),'darkMetal'),
          box((0,.026,-.006),(.054,.101,.129),'wood'),
          hollow_y([(-.759,.063,.063,.165),(-.738,.064,.064,.165),(-.687,.046,.046,.165),(-.16,.037,.037,.165)],.015,'darkMetal',16),
          loft([(-.195,.044,.044,0,.165),(-.176,.047,.047,0,.165),(-.093,.041,.041,0,.165)],'darkMetal',12),
          rod((0,-.56,.065),(0,-.12,.065),.026,'darkMetal',12),
          loft([(-.477,.052,.048,0,.05),(-.45,.06,.057,0,.05),(-.258,.06,.057,0,.05),(-.236,.049,.046,0,.05)],'wood',16,.68))
    # Fold-stock profile built in YZ, still pointing back along +Y.
    stock=plate([(.07,.137),(.26,.126),(.395,.045),(.387,-.023),(.285,.010),(.111,.052)],.058,'wood')
    stock.transform(lambda p:(p[2],p[0],p[1]));a.put(nd,stock,box((0,.381,.004),(.069,.041,.157),'darkMetal'))
    for y in (-.434,-.39,-.347,-.304):a.put(nd,hollow_y([(y-.007,.061,.059,.05),(y+.007,.061,.059,.05)],.009,'darkMetal',12,.65))
    for s in (-1,1):
        a.put(nd,box((s*.041,-.48,.177),(.016,.31,.014),'glow'))
    for y in (-.045,.006,.057):
        a.put(nd,rod((-.052,y,.065),(-.052,y,.163),.013,'wood',8),rod((-.052,y,.151),(-.052,y,.175),.015,'trim',8))
    a.put(nd,box((0,-.682,.226),(.023,.031,.036),'darkMetal'))

def rocket(a):
    nd='rocket'
    a.put(nd,hollow_y([(-.732,.102,.102,.21),(-.686,.106,.106,.21),(.29,.10,.10,.21),(.402,.125,.125,.21),(.48,.134,.134,.21)],.022,'darkMetal',20),
          hollow_y([(.449,.135,.135,.21),(.49,.135,.135,.21)],.025,'metal',20),
          hollow_y([(-.748,.107,.107,.21),(-.710,.109,.109,.21)],.019,'metal',20),
          loft([(-.842,.003,.003,0,.21),(-.805,.035,.035,0,.21),(-.726,.071,.071,0,.21),(-.676,.073,.073,0,.21)],'accent',20),
          box((0,.022,.018),(.058,.128,.143),'darkMetal'),box((0,-.30,.033),(.066,.08,.176),'darkMetal'),
          box((0,-.62,.315),(.025,.083,.069),'metal'))
    for y in (-.562,.223):
        a.put(nd,hollow_y([(y-.038,.110,.110,.21),(y+.038,.110,.110,.21)],.014,'trim',20),
              torus((0,y,.21),.112,.007,'glow',n=24,m=4))
    a.put(nd,box((0,-.05,.112),(.099,.292,.053),'darkMetal'))

def spread(a):
    nd='spread'
    a.put(nd,box((0,-.072,.133),(.159,.273,.131),'darkMetal'),
          box((0,.023,-.006),(.059,.136,.135),'leather'),
          box((0,-.161,.041),(.12,.104,.057),'leather'),
          box((0,-.112,.204),(.058,.106,.022),'glow'),
          box((0,.034,.202),(.032,.030,.035),'darkMetal'))
    for s in (-1,0,1):
        barrel=hollow_y([(-.449,.021,.021,.14),(-.425,.024,.024,.14),(-.201,.023,.023,.14)],.009,'metal',14)
        ang=s*math.radians(17)
        barrel.transform(lambda p:(s*.046+p[0]*math.cos(ang)-(p[1]+.201)*math.sin(ang),-.201+p[0]*math.sin(ang)+(p[1]+.201)*math.cos(ang),p[2]))
        a.put(nd,barrel)

BUILDERS={'blade':blade,'gauntlets':gauntlets,'whip':whip,'scythe':scythe,'pistol':pistol,'shotgun':shotgun,'rocket':rocket,'spread':spread}
