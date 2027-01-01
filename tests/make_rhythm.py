"""リズム確認用の楽譜: 2声・連桁・付点・タイ・隣り合う弦の数字のずれ。python3 tests/make_rhythm.py"""
import random, os, sys, json
from PIL import Image, ImageDraw, ImageFont
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SEED, OUT = (int(sys.argv[1]), sys.argv[2]) if len(sys.argv) > 2 else (11, 'tests/rhythm')
NOISE = float(os.environ.get('NOISE', '.08')); random.seed(SEED); W, H, S = 1654, 2339, 2
im = Image.new("L", (W*S, H*S), 255); d = ImageDraw.Draw(im); F = lambda s: ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", int(s*S))
line = lambda a, b, c, e, w=2: d.line((a*S, b*S, c*S, e*S), fill=0, width=int(w*S))
MEL = [[1, 1, 1, 1], [.5]*8, [1, .5, .5, 1, 1], [1.5, .5, 1, 1], [.5, .5, 1, .5, .5, 1], [2, 1, 1], [.25, .25, .25, .25, 1, .5, .5, 1], [.5, 1, .5, 1, 1], [.75, .25, 1, 2], [1, 1, 2]]
BASS = [[1, 1, 1, 1], [2, 2], [2, 1, 1], [4]]
OPEN = [64, 59, 55, 50, 45, 40]; LET = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]; truth = []; bar = 0
g, t = 13, 17; L, R = 110, W-110
def head(x, y, hollow):
    lay = Image.new("L", (80*S, 80*S), 0); q = ImageDraw.Draw(lay); c = 40*S; q.ellipse((c-g*.62*S, c-g*.46*S, c+g*.62*S, c+g*.46*S), fill=255)
    if hollow: q.ellipse((c-g*.5*S, c-g*.22*S, c+g*.5*S, c+g*.22*S), fill=0)
    lay = lay.rotate(22 if not hollow else 30, center=(c, c)); im.paste(0, (int(x*S-c), int(y*S-c)), lay)
y0 = 260
for sysn in range(5):
    ty = y0+4*g+110
    for i in range(5): line(L, y0+i*g, R, y0+i*g, 1.3)
    for i in range(6): line(L, ty+i*t, R, ty+i*t, 1.3)
    line(L, y0, L, ty+5*t, 2); d.text(((L+22)*S, (y0+2*g)*S), "G", font=F(52), anchor="mm", fill=0); d.text(((L+20)*S, (ty+2.5*t)*S), "T\nA\nB", font=F(24), anchor="mm", fill=0)
    n = 3; x = L+65; bw = (R-x)/n
    for b in range(n):
        bar += 1; bx = x+b*bw; mel, bas = random.choice(MEL), random.choice(BASS); ev = {}
        p = 0
        for k, v in enumerate(mel): ev.setdefault(p, {})["m"] = [v, k > 0 and random.random() < .08]; p += v
        p = 0
        for v in bas: ev.setdefault(p, {})["b"] = [v, False]; p += v
        on = sorted(ev); io = [(on[i+1] if i+1 < len(on) else 4)-on[i] for i in range(len(on))]
        ws = [v**.6*random.uniform(1-NOISE, 1+NOISE) for v in io]; k = (bw-44)/sum(ws); px = []; c = bx+26
        for w in ws: px.append(c); c += w*k
        d.text((bx*S, (y0-52)*S), random.choice(["C", "Am7", "G7", "F"]), font=F(24), fill=0); stems = []
        for o, xx in zip(on, px):
            strs = []
            if "m" in ev[o]:
                v, tie = ev[o]["m"]; s, f = random.randint(0, 2), random.choice([0, 1, 2, 3, 5, 7]); nm = [(s, f)]
                if random.random() < .25: nm.append((s+1, random.choice([0, 1, 2, 3])))
                if not tie: strs += nm
                stems.append((o, xx, v, nm))
            if "b" in ev[o]:
                v = ev[o]["b"][0]; lows = random.choice([[5], [4], [4, 5], [4, 5], [3]]); nb = [(s, random.choice([0, 2, 3])) for s in lows if s not in [a for a, _ in strs]]; strs += nb; bys = []
                for (s, f) in nb: m = OPEN[s]+f+12; yy = y0+4*g-((m//12-5)*7+LET[m%12]-2)*g/2; bys.append(yy); head(xx, yy, v >= 2); [line(xx-g, q, xx+g, q, 1.3) for q in [y0+4*g+j*g for j in range(1, 6)] if q <= yy+1]
                if v < 4 and bys: line(xx-g*.56, min(bys), xx-g*.56, max(bys)+3.3*g, 1.5)
            # TAB: 隣り合う弦は数字を横にずらす
            strs.sort(); off = {}
            for i, (s, f) in enumerate(strs): off[s] = t*.85 if (s-1) in off and off[s-1] == 0 and s >= 4 else 0
            for s, f in strs:
                X, Y = xx+off[s], ty+s*t; w = d.textlength(str(f), font=F(19))/S; d.rectangle(((X-w/2-1.5)*S, (Y-8)*S, (X+w/2+1.5)*S, (Y+8)*S), fill=255); d.text((X*S, Y*S), str(f), font=F(19), anchor="mm", fill=0)
            if strs: truth.append([bar, o, sorted([s, f] for s, f in strs)])
        grp = {}
        for (o, xx, v, nm) in stems:
            ys = [y0+4*g-(((OPEN[s]+f+12)//12-5)*7+LET[(OPEN[s]+f+12)%12]-2)*g/2 for s, f in nm]
            for yy in ys:
                head(xx, yy, v >= 2)
                for j in range(1, 5):
                    if y0-j*g >= yy-1: line(xx-g, y0-j*g, xx+g, y0-j*g, 1.3)
                    if y0+4*g+j*g <= yy+1: line(xx-g, y0+4*g+j*g, xx+g, y0+4*g+j*g, 1.3)
                if v in (1.5, .75): r = g*.19; dy = yy-g/2 if abs((yy-y0)/g-round((yy-y0)/g)) < .1 else yy; d.ellipse(((xx+g*1.25-r)*S, (dy-r)*S, (xx+g*1.25+r)*S, (dy+r)*S), fill=0)
            if v < 4: grp.setdefault((int(o), v) if v >= 1 else (int(o), 0), []).append((xx+g*.56, ys, v))
        for (_, kind), m in grp.items():
            top = min(min(y) for _, y, _ in m)-3.3*g
            for (sx, ys, v) in m: line(sx, max(ys), sx, top, 1.5)
            if kind: continue
            def beam(a, c, y): d.polygon([(a*S, y*S), (c*S, y*S), (c*S, (y+g*.5)*S), (a*S, (y+g*.5)*S)], fill=0)
            if len(m) == 1:
                sx, _, v = m[0]
                for q in range(1 if v >= .5 else 2): d.polygon([(sx*S, (top+q*g*.8)*S), ((sx+g*.9)*S, (top+g*1.5+q*g*.8)*S), ((sx+g*.8)*S, (top+g*2.3+q*g*.8)*S), (sx*S, (top+g*.9+q*g*.8)*S)], fill=0)
            else:
                beam(m[0][0], m[-1][0], top)
                for i, (sx, _, v) in enumerate(m):
                    if v != .25: continue
                    if i+1 < len(m) and m[i+1][2] == .25: beam(sx, m[i+1][0], top+.75*g)
                    elif i and m[i-1][2] != .25: beam(sx-g, sx, top+.75*g)
        line(bx+bw, y0, bx+bw, y0+4*g, 2); line(bx+bw, ty, bx+bw, ty+5*t, 2)
    y0 += 410
im.resize((W, H), Image.LANCZOS).save(OUT+".png"); json.dump(truth, open(OUT+"-truth.json", "w"))
