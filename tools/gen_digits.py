"""学習用のTAB譜画像を作る: python3 tools/gen_digits.py 出力先 枚数 種 train|test"""
import sys, random, os, json, io
from PIL import Image, ImageDraw, ImageFont, ImageFilter
out, count, seed, mode = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
random.seed(seed); os.makedirs(out, exist_ok=True)
A, B = "/System/Library/Fonts/", "/System/Library/Fonts/Supplemental/"
TRAIN = [A+"Helvetica.ttc", B+"Arial.ttf", B+"Arial Bold.ttf", B+"Arial Italic.ttf", B+"Arial Narrow.ttf", B+"Arial Narrow Bold.ttf", B+"Times New Roman.ttf", B+"Times New Roman Bold.ttf",
  B+"Times New Roman Italic.ttf", B+"Georgia Bold.ttf", A+"Palatino.ttc", B+"Verdana.ttf", B+"Tahoma.ttf", B+"Trebuchet MS.ttf", B+"GillSans.ttc", B+"Futura.ttc", B+"Courier New Bold.ttf",
  A+"LucidaGrande.ttc", A+"Optima.ttc", A+"Avenir.ttc", A+"Menlo.ttc", B+"Baskerville.ttc", B+"Bodoni 72.ttc", B+"Rockwell.ttc", B+"Charter.ttc", B+"PTSans.ttc", B+"PTSerif.ttc", A+"Geneva.ttf",
  B+"Arial Rounded Bold.ttf", B+"DIN Alternate Bold.ttf", A+"SFCompact.ttf", A+"ヒラギノ角ゴシック W6.ttc", A+"ヒラギノ角ゴシック W3.ttc", A+"NewYork.ttf", B+"Microsoft Sans Serif.ttf", B+"STIXTwoText.ttf"]
TEST = [A+"HelveticaNeue.ttc", A+"Times.ttc", B+"Verdana Bold.ttf", A+"Avenir Next.ttc", A+"ヒラギノ明朝 ProN.ttc", B+"Tahoma Bold.ttf", B+"Trebuchet MS Bold.ttf", B+"Iowan Old Style.ttc", B+"Seravek.ttc", A+"ヒラギノ丸ゴ ProN W4.ttc"]
fonts = [f for f in (TRAIN if mode == "train" else TEST) if os.path.exists(f)]
meta = []
for n in range(count):
    path = random.choice(fonts); gap = random.uniform(9, 24); S = 3
    W, H = 1000, int(gap*9); im = Image.new("L", (W*S, H*S), 255); d = ImageDraw.Draw(im); g = gap*S
    top = 2*g; lw = max(1, int(g*random.uniform(.05, .12))); L, R = 20*S, (W-20)*S
    for i in range(6): d.line((L, top+i*g, R, top+i*g), fill=0, width=lw)
    size = g*random.uniform(1.0, 1.55); f = ImageFont.truetype(path, int(size)); mode_ = random.random(); box = mode_ < .62; tight = .62 <= mode_ < .8; labels = []  # tight: 弦の線が数字のすぐ際まで来る譜面
    jit = random.choice([.06, .06, .14])
    x = L + g*2.5; bar = 0
    d.text((L+g, top+2.5*g), "T\nA\nB", font=ImageFont.truetype(path, int(g*1.4)), anchor="mm", fill=0, align="center")
    def num(x, s, txt):
        y = top+s*g; bb = d.textbbox((0, 0), txt, font=f); w, h = bb[2]-bb[0], bb[3]-bb[1]
        ox, oy = x-w/2-bb[0], y-h/2-bb[1]+random.uniform(-jit, jit)*g
        if box: d.rectangle((x-w/2-g*.08, y-h*.5, x+w/2+g*.08, y+h*.5), fill=255)
        if tight: q = random.uniform(.1, .5)*w; d.rectangle((x-q, y-h*.42, x+q, y+h*.42), fill=255)
        d.text((ox, oy), txt, font=f, fill=0); 
        cs = []
        for i, c in enumerate(txt):
            p0 = d.textlength(txt[:i], font=f); cb = d.textbbox((ox+p0, oy), c, font=f); cs.append([(cb[0]+cb[2])/2/S, c])
        labels.append([x/S, s, txt, cs]); return w
    while x < R - 3*g:
        strings = random.sample(range(6), random.choice([1, 1, 1, 2, 2, 3, 4])); w = g
        for s in strings:
            r = random.random()
            if r < .06: # 数字以外
                t = random.choice(["x", "X", "H", "P", "S", "(", ")", "/", "\\", "-", "~", "h", "p", "T", "A", "B", "♮"]); y = top+s*g
                if box: d.rectangle((x-g*.3, y-g*.4, x+g*.3, y+g*.4), fill=255)
                d.text((x, y), t, font=f, fill=0, anchor="mm"); labels.append([x/S, s, "?"]); continue
            w = max(w, num(x, s, str(random.randint(0, 9) if random.random() < .82 else random.randint(10, 24))))
            if random.random() < .04: d.text((x-w*.75, top+s*g), "(", font=f, fill=0, anchor="mm"); d.text((x+w*.75, top+s*g), ")", font=f, fill=0, anchor="mm")
        if len(strings) == 1 and w < g*1.1 and random.random() < .12: rr = g*random.uniform(.75, .98); d.ellipse((x-rr, top+strings[0]*g-rr, x+rr, top+strings[0]*g+rr), outline=0, width=lw+1)
        if random.random() < .5: d.line((x, top+5*g+g*.9, x, top+5*g+g*2.4), fill=0, width=lw+1)
        step = g*random.uniform(1.9, 4)
        if random.random() < .12:
            s = random.randint(0, 5); d.arc((x+w*.6, top+s*g-g*.9, x+step, top+s*g+g*.1), 200, 340, fill=0, width=lw+1)
        if random.random() < .08: s = random.randint(0, 5); d.line((x+w*.7, top+s*g+g*.3, x+step-w*.7, top+s*g-g*.3), fill=0, width=lw+1)
        x += step; bar += 1
        if random.random() < .1: # 休符(8分・16分・全休符・2分休符)
            s = random.randint(1, 4); y = top+s*g; k = g*random.uniform(.85, 1.15)
            if random.random() < .7:
                for q in range(random.choice([1, 1, 2])):
                    X, Y = x-q*k*.16, y-k*.45+q*k*.75; d.ellipse((X-k*.42, Y-k*.2, X-k*.06, Y+k*.16), fill=0); d.arc((X-k*.4, Y-k*.5, X+k*.5, Y+k*.3), 20, 120, fill=0, width=int(lw*1.6)+1)
                d.line((x+k*.42, y-k*.6, x-k*random.uniform(.0, .15), y+k*random.uniform(.95, 1.3)), fill=0, width=int(lw*1.6)+1)
            else: a = random.choice([-k*.45, 0]); d.rectangle((x-k*.55, y+a, x+k*.55, y+a+k*.45), fill=0)
            labels.append([x/S, s, "?"]); x += g*random.uniform(1.6, 3)
        if bar % 6 == 0 and random.random() < .7: d.line((x, top, x, top+5*g), fill=0, width=lw+random.choice([0, 1, 3])); x += g*random.uniform(1, 2.5)
    im = im.resize((W, H), Image.BOX if random.random() < .5 else Image.LANCZOS)
    if random.random() < .5: im = im.filter(ImageFilter.GaussianBlur(random.uniform(.2, max(.3, gap*.05))))
    lo, hi = random.randint(0, 70), random.randint(190, 255); im = im.point(lambda v: lo+v*(hi-lo)//255)
    if random.random() < .5: im = Image.blend(im, Image.effect_noise((W, H), random.uniform(10, 50)), .08)
    b = io.BytesIO(); im.save(b, "JPEG", quality=random.randint(45, 95)); im = Image.open(b); k = 20/gap # 本番と同じく、線の間隔を20画素にそろえる
    im = im.resize((round(W*k), round(H*k)), Image.BICUBIC); native = gap
    for l in labels:
        l[0] *= k
        if len(l) > 3: l[3] = [(c*k, t) for c, t in l[3]]
    open(f"{out}/{n}.raw", "wb").write(im.tobytes()); meta.append(dict(w=im.width, h=im.height, top=top/S*k, gap=20, native=native, x0=round(20*k), x1=im.width-round(20*k), labels=labels, font=os.path.basename(path)))
json.dump(meta, open(f"{out}/meta.json", "w"))
