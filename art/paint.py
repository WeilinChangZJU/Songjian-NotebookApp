from pathlib import Path
from math import sin, cos, pi, sqrt, exp
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
S = 5
W, H = 288*S, 235*S
random.seed(883)
rand = random.uniform
normal = np.random.default_rng(7642)
x = np.arange(W, dtype='f') / S
X, Y = np.meshgrid(x, np.arange(H, dtype='f') / S)
canvas = Image.new('RGBA', (W,H))

def rgb(hex):
    return np.array([int(hex[k:k+2],16) for k in (0,2,4)], dtype='f')

def layer():
    global d, paper
    paper = Image.new('RGBA',canvas.size)
    d = ImageDraw.Draw(paper)

def set_layer(img):
    canvas.alpha_composite(img)

def dry(sigma=0):
    set_layer(paper.filter(ImageFilter.GaussianBlur(sigma*S)) if sigma else paper)

def noise(dx,dy=None):
    f = normal.standard_normal((int(235/(dy or dx))+1, int(288/dx)+1),dtype='f')
    return np.array(Image.fromarray(f).resize((W,H), Image.Resampling.BICUBIC))

def clamp(a):
    return np.clip(a,0.,1.)

def smooth(a):
    v = clamp(a)
    return v*v*(3-2*v)

def wash(alpha,dark,light=None,blend=.5):
    da = np.zeros((H,W,4),'f')
    da[:,:,:3] = rgb(dark)
    if light:
        da[:,:,:3] += (rgb(light)-rgb(dark))*np.asarray(clamp(blend))[...,None]
    da[:,:,3] = clamp(alpha)*255
    set_layer(Image.fromarray(np.clip(da,0,255).astype('uint8')))

def points(ps):
    return [(round(x*S),round(y*S)) for x,y in ps]

def poly(ps,c):
    d.polygon(points(ps),c)

def oval(x,y,w,h,c):
    d.ellipse(points([(x-w,y-h),(x+w,y+h)]),c)

def line(ps,c,w):
    d.line(points(ps),c,max(1,round(w*S)),joint='curve')

def spline(ps,n=8):
    pts = np.array([ps[0]] + list(ps) + [ps[-1]],'f')
    a,b,c,e = [pts[j:j+len(ps)-1] for j in range(4)]
    t = np.arange(n,dtype='f')[None,:,None]/n
    z = b[:,None,:] + t*((c-a)[:,None,:]+t*((2*a-5*b+4*c-e)[:,None,:]+t*(3*b-a-3*c+e)[:,None,:]))*.5
    return np.concatenate([z.reshape(-1,len(ps[0])),pts[-1:]])

def stroke(ps,c):
    z = spline(ps)
    a,b,w = z.T
    u,v = np.gradient(a),np.gradient(b)
    g = w/(2*np.maximum(np.hypot(u,v),.001))
    poly(list(zip(a+g*v,b-g*u)) + list(zip(a-g*v,b+g*u))[::-1],c)

def tree(x,y,h,c):
    k = rand(-.12,.12)
    rad = h*rand(.085,.19)
    line([(x,y+.5),(x+k*h,y-h)], c, h/35)
    for i in range(22):
        r = rand(.05,.92)
        y0 = y-h*(1-r)
        x0 = x+h*(1-r)*k
        l = rad*(.2+r)*rand(.61,1.22)*(-1)**i
        poly([(x0,y0-h*.125),(x0+l*.7,y0-rand(0,.07)*h),(x0+l,y0+rand(.01,.1)*h),
              (x0+l*.45,y0+rand(-.02,.05)*h),(x0,y0+h*.07)],c)

def ridge(pts, rough, dark, light, opacity, depth, base, trees=0, blur=0):
    a,b = spline(pts,16).T
    z = np.interp(x,a,b).astype('f')
    def fr(n):
        knot = np.arange(-n,290+n,n)
        return np.interp(x,knot,normal.standard_normal(len(knot)))
    for n in (8,4,2,1,.5,.25):
        z += fr(n)*rough*(n**.62)*.39
    body = noise(11,36)*.13 + noise(3.7,24)*.12 + noise(.8,11)*.055
    body += np.roll(np.clip(z[4:]-z[:-4],-3,3).tolist()+[0]*4,2)*.028
    body += noise(2.5)*.05 + noise(.65)*.058 + dust*.053
    height = Y-z
    face = .26 + .7*clamp(height/depth) + body
    fog = smooth((base-Y+noise(23,4)*2)*.035)
    alpha = smooth(height*2+.5)*opacity*fog
    if trees:
        layer()
        for i in range(700):
            u = rand(-1,289)
            v = z[min(W-1,max(0,int(u*S)))]
            if v>base-4: continue
            h = trees*rand(.26,1.3)
            tree(u,v+h*.27,h,'#'+dark)
        cover = np.asarray(paper.getchannel('A'),dtype='f')/255
        alpha = np.maximum(alpha,cover*opacity*fog)
    wash(alpha,dark,light,face)
    if blur:
        canvas.paste(canvas.filter(ImageFilter.GaussianBlur(blur*S)))
    return z

dust = noise(.25)
cloud = noise(75,13)*.2 + noise(41,6)*.08 + noise(2,.8)*.016
wash(smooth((Y+cloud*25-22)/115)*.5,'cedfd6','f0f3ed',.36+cloud)
R = np.hypot(X-85,Y-58)
wash(.19*np.exp(-(R/21)**2),'ffdbc1')
wash(smooth((11.3-R)*1.32)*(.80+noise(2)*.022+dust*.032),
     'ca7256','efd0ad',.15+.55*clamp((Y-50)/22))
wash(smooth((Y-59+cloud*5)/12)*np.exp(-((Y-69)/13)**2)*.46,'f2f4eb')

ridge([(-10,74),(6,65),(12,68),(28,58),(40,62),(53,81),(72,94),(102,95),(122,83),
       (133,85),(150,69),(159,73),(176,61),(188,57),(214,77),(231,63),(249,48),
       (257,53),(275,47),(303,59)],.93,'709d91','e2ebe3',.33,38,136,blur=.33)
ridge([(-10,96),(16,84),(27,87),(48,78),(52,80),(72,101),(99,120),(119,115),
       (135,106),(153,90),(176,102),(190,93),(201,76),(213,82),(223,78),(235,88),
       (257,72),(284,63),(312,75)],.8,'65948b','d1e3db',.43,48,161,blur=.22)
ridge([(-10,85),(8,86),(18,96),(31,94),(48,107),(56,111),(71,120),(79,117),
       (96,129),(121,142),(139,142),(161,124),(172,122),(196,111),(209,106),(226,93),
       (237,86),(247,94),(257,88),(273,73),(282,76),(311,63)],
       .88,'4a8078','c6dad0',.56,40,177,2.8,.18)
wash(.59*np.exp(-((Y-141+cloud*22)/16)**2),'eff3ea')
ridge([(-10,156),(26,153),(78,166),(113,154),(136,145),(151,144),(179,124),
       (190,122),(213,130),(229,119),(258,103),(284,90),(303,99)],
       .68,'447d75','c6d9cf',.67,40,188,3,.15)
ridge([(-10,106),(10,104),(30,114),(53,127),(66,139),
       (81,139),(100,153),(109,156),(140,170),(218,193),(305,173)],
       .62,'326d68','b6d2c7',.69,44,196,4,.13)

def lake():
    under = smooth((Y-159+cloud*6)/15)
    surface = noise(26,.42)*.094 + noise(8,.24)*.052
    wash(under,'b4cec4','f2f4ea',.93-.66*clamp((Y-170)/56)+surface+cloud*.14)
    layer()
    for _ in range(480):
        u,v = rand(0,288),rand(171,241)
        n = rand(.7,13)
        line([(u,v),(u+n,v)], (255,253,230,random.randint(40,130)),rand(.08,.45))
    dry(.09)
lake()

ridge([(-10,137),(11,134),(32,148),(57,155),(78,166),(96,182),
       (129,190),(157,189),(183,174),(216,160),(245,135),(272,123),(313,128)],
       .4,'2e635d','a7c8bd',.83,61,197,6,.10)

def bird(x,y,r,slope=0):
    pts = [(-6,-2,0),(-3,-1.6,.61),(-1,-.72,.45),(0,.11,.85),
           (1.8,-1.4,.61),(3.8,-2.0,.48),(6,-2.3,.06)]
    stroke([(x+u*r,y+(v+slope*u)*r,w*r) for u,v,w in pts],'#415f5b')
layer()
bird(123,74,.89,.19)
bird(136,68,.82,-.2)
bird(143,74,.53,-.24)
bird(157,57,.47,.29)
dry(.075)

def skiff(x,y):
    layer()
    c = '#476962'
    line([(x-9,y+1),(x+11,y+1)],(92,139,117,101),.45)
    line([(x-10,y+1.6),(x+4,y+1.6)],(66,125,111,80),.32)
    line([(x+2,y+2.2),(x+6,y+2.2)],(80,106,83,60),.5)
    stroke([(x-10,y-1.9,.24),(x-6,y-.86,.96),(x+4,y-.62,1.44),(x+11,y-2.27,.16)],c)
    poly([(x+1,y-1),(x+1.6,y-3.1),(x+3.3,y-3.8),(x+6.5,y-3.4),(x+7.7,y-1.2)],'#648479')
    line([(x-8,y+2.8),(x-1,y-6)],c,.36)
    poly([(x-4.7,y-1),(x-4.4,y-3.8),(x-3.6,y-5.2),(x-2.2,y-4.9),(x-2.8,y-1)],c)
    oval(x-3.3,y-5.7,.52,.74,c)
    poly([(x-4.7,y-6),(x-3.3,y-7),(x-1.9,y-6)],'#846951')
    dry(.06)
skiff(113,194)

def bank(ps,c,trees):
    layer()
    a,b = spline(ps,17).T
    poly(list(zip(a,b)) + [(a[-1],247),(a[0],247)],c)
    for _ in range(480):
        u = rand(a[0],a[-1])
        v = np.interp(u,a,b)
        h = rand(.35,1.6)
        oval(u,v,h,h*rand(.33,.77),c)
    for u,h in trees:
        v = np.interp(u,a,b)
        tree(u,v+1,h,c)
    dry(.07)

bank([(-10,161),(9,169),(26,180),(48,190),(60,195),(81,200),(93,202),(105,206),(110,210),(128,217),(134,241)],'#5e8f83',
     [(u,rand(5,14)*(1-u/108)) for u in np.arange(-5,89,1.8)])
bank([(-5,184),(15,189),(27,199),(47,209),(64,214),(92,219),(115,229),(140,241)],'#31685f',
     [(-2,21),(4,17),(8,26),(14,15),(17,21),(22,15),(26,18),(29,25),(34,13),(40,12),(45,16),
      (51,14),(57,21),(61,14),(64,19),(69,9),(72,16),(79,9),(83,10),(89,13),(97,8),(102,10),(112,6)])
bank([(110,247),(139,226),(160,218),(174,216),(183,207),(196,208),(210,200),(222,192),
      (236,189),(267,165),(290,152),(306,149)],'#3f7468',
     [(u,rand(5,14)) for u in np.arange(171,314,3.7)])
bank([(94,254),(128,236),(158,233),(184,217),(196,218),(208,213),(216,211),(229,197),
      (244,193),(259,188),(277,175),(296,171)],'#24564f',
     [(u,rand(3,16)) for u in np.arange(250,300,3.5)])

layer()
ink='#183f3b'
def branch(*ps):
    stroke(ps,ink)

def pad(x,y,w,h):
    for _ in range(max(1,int(w*1.5))):
        t = rand(-1,1)
        a = x+t*w
        b = y-h*(1-t**2)*rand(.32,1.25)
        r = rand(1,2.3)
        c = random.choice([ink, ink, '#1c4b45','#19443e','#245449'])
        line([(a,b),(x+t*w*.6,y)],ink,.58)
        oval(a,b,r,r*.66,c)
        for _ in range(16):
            q = rand(-2.9,.24)
            l = r*rand(.6,1.68)
            line([(a,b),(a+cos(q)*l,b+sin(q)*l)],c,rand(.14,.38))

def tuft(x,y,n):
    for _ in range(n):
        a,b = x+rand(-5.2,5.2),y+rand(-8,.3)
        line([(x,y+2),((x+a)/2,b+1),(a,b)],ink,.5)
        pad(a,b,rand(1.6,3.3),rand(1.2,2.3))

branch((285,197,14),(268,190,11),(254,178,8),(234,166,6.5),(224,156,5.2),
       (224,150,5),(232,141,4),(231,135,3),(235,128,3),(232,121,2.3),(237,111,.74))
branch((252,179,5),(242,168,5),(241,156,3.3),(249,149,2.6),(254,137,1.95),
       (263,128,1.3),(268,126,.75))
branch((225,149,4),(213,154,3.35),(199,153,2.37),(190,149,1.2),(182,149,.51))
branch((221,151,2),(211,149,1.49),(203,143,1),(194,141,1.02))
branch((206,154,2),(198,158,1.33),(183,159,.92),(175,156,.35))
branch((192,159,1),(189,163,.73),(183,164,.28))
branch((245,154,2),(253,151,1.9),(263,151,1.4),(276,155,.76),(284,151,.31))
branch((257,151,1.26),(263,146,1),(262,140,.48))
branch((266,152,1),(275,149,.82),(279,143,.36))
branch((232,132,3),(226,132,2),(219,127,1.3),(208,125,.64))
branch((225,132,2),(218,133,1.2),(209,132,.51))
branch((233,122,2),(228,117,1.24),(223,118,.6))
branch((233,123,1.84),(243,121,1.49),(250,115,.95))
branch((242,121,1),(252,123,.8),(255,122,.44))
branch((233,137,2),(243,133,1.47),(249,128,.84))
branch((247,174,3),(235,171,2),(224,172,1.4),(219,170,.68))
branch((241,156,2),(245,152,1.45),(244,145,.9),(242,141,.4))
branch((253,175,3),(265,175,1.9),(272,171,1.12),(278,167,.66))
branch((256,178,2),(268,180,1.2),(277,179,.69))
branch((268,192,4),(259,190,2),(256,188,.85))
stroke([(281,196,1),(261,183,1.48),(252,176,.84),(240,171,.1)],'#346258')
stroke([(248,174,.35),(230,162,1),(225,155,.53),(226,149,.13)],'#39675a')
stroke([(242,168,.14),(242,160,.51),(245,153,.16)],'#315e54')
for i in [(235,115,11,5.2),(224,117,5,2.1),(248,116,5.4,3.6),(258,122,6.4,2.7),
          (210,126,7.2,5),(220,126,5,2.7),(208,132,5.5,2.3),(245,130,5,2.7),
          (267,128,8,3.9),(275,130,6,2.6),(256,135,4,1.9),(244,142,4,1.4),(266,144,6,3.3),
          (281,146,9,4),(284,152,5,1.5),(189,151,11,4.5),(199,144,7.2,3.8),(207,146,4.6,2.54),
          (175,157,7.2,3.6),(183,159,4.4,1.3),(212,151,3,2.6),(218,170,6,2.6),(280,168,6,2.9)]:
    pad(*i)
dry(.075)
bank([(-10,208),(16,211),(33,218),(50,225),(64,232),(85,241)],'#1d4c46',
     [(u,rand(2,11)) for u in np.arange(-6,80,2.5)])

def stone(x,y,w,h):
    c = random.choice(['#1e4d46','#1e4841','#1b4941','#1d514b'])
    s = [(-1,.16),(-.95,-.15),(-.39,-.8),(.41,-1),(.82,-.6),(1,-.28),(.81,.18),(.21,.35)]
    pts = [(x+w*(i+rand(-.11,.11)),y+h*(j+rand(-.12,.11))) for i,j in s]
    poly(pts,c)
    poly([pts[k] for k in (0,1,2,3)]+[(x-.2*w,y-.5*h)],'#285950')
    poly([pts[k] for k in (2,3)]+[(x-.3*w,y-.64*h)],'#366559')
    poly([pts[k] for k in (3,4,5,6,7)]+[(x+.32*w,y-.3*h)],ink)
    for _ in range(6):
        a,b=rand(-.7,.16),rand(-.55,-.24)
        line([(x+w*a,y+h*b),(x+w*(a+.2),y+h*(b-.18))],'#306055',rand(.08,.6))

layer()
poly([(154,243),(188,227),(217,218),(236,209),(256,205),(274,194),(296,186),(296,243)],ink)
for j in range(28):
    u=rand(195,305)
    v=227-.42*(u-194)
    tuft(u,v,3)
for i in range(3):
    for j in range(13):
        u = rand(191,299)
        v = 233-.43*(u-194) + i*11
        stone(u,v,rand(6,21),rand(4,14))
    for j in range(11):
        u = rand(182,298)
        v = 231-.42*(u-194) + i*11
        tuft(u,v,2)
for j in range(12):
    u = rand(-5,56)
    stone(u,222+.41*u,rand(5,13),rand(3,6))
    tuft(u,220+.43*u,2)
for j in range(30):
    u = rand(-5,50)
    tuft(u,226+.47*u,5)
dry(.09)
wash(.35*smooth((Y-212+cloud*8)/23),'1f524c')

rgba = np.asarray(canvas,dtype='f').copy()
rgba[:,:,:3] += (noise(1.7)*1.4+noise(.45)*2.63+dust*3.5)[:,:,None]
rgba[rgba[:,:,3]==0,:3] = 0
result = Image.fromarray(np.clip(rgba,0,255).astype('uint8'))
result = result.resize((288*4,235*4),Image.Resampling.LANCZOS)
z = np.asarray(result).astype('f')
z[:,:,:3] = np.round(z[:,:,:3]/4)*4
z[:,:,3] = np.round(z[:,:,3]/4)*4
z[z[:,:,3]==0,:3] = 0
result = Image.fromarray(np.clip(z,0,255).astype('uint8'))
result.save(HERE.parent/'web'/'mountains.png',optimize=True)
for k in (1,3):
    preview = Image.new('RGBA',(288*k,235*k),'#f1f4ef')
    preview.alpha_composite(result.resize(preview.size,Image.Resampling.LANCZOS))
    preview.convert('RGB').save(HERE/f'proof-{k}.png')
