from PIL import Image, ImageDraw
from pathlib import Path
base=Path(__file__).resolve().parent.parent
s=12
im=Image.new("RGBA",(64*s,64*s))
d=ImageDraw.Draw(im)
def dot(x,y,r,color):
    d.ellipse([(x-r)*s,(y-r)*s,(x+r)*s,(y+r)*s],fill=color)
def line(xy,w,color):
    d.line([(int(x*s),int(y*s)) for x,y in xy],fill=color,width=int(w*s),joint="curve")
    for x,y in xy: dot(x,y,w/2,color)
d.rounded_rectangle((0,0,64*s-1,64*s-1),radius=16*s,fill='#216359')
dot(42,17,5.2,'#f2bb87')
line([(10,42),(25,18),(35.5,35)],3.45,'#fffff2')
line([(24,47),(42,28),(54,42)],3.45,'#fffff2')
line([(33,48),(42,39)],3,'#b7dace')
im=im.resize((256,256),Image.Resampling.LANCZOS)
im.save(base/'songjian.ico',sizes=[(x,x) for x in [16,20,24,32,40,48,64,128,256]])
im.save(base/'web'/'logo.png')
