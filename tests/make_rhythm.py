"""音とリズムの確認用の楽譜: 調号・臨時記号・2声・連桁・付点・タイ・隣り合う弦の数字のずれ。python3 tests/make_rhythm.py"""
import random, os, sys, json
from PIL import Image, ImageDraw, ImageFont
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SEED, OUT = (int(sys.argv[1]), sys.argv[2]) if len(sys.argv) > 2 else (11, 'tests/rhythm')
NOISE = float(os.environ.get('NOISE', '.08')); random.seed(SEED); W, H, S = 1654, 2339, 2
im = Image.new("L", (W*S, H*S), 255); d = ImageDraw.Draw(im); F = lambda s: ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", int(s*S))
line = lambda a, b, c, e, w=2: d.line((a*S, b*S, c*S, e*S), fill=0, width=int(w*S))
MEL = [[1, 1, 1, 1], [.5]*8, [1, .5, .5, 1, 1], [1.5, .5, 1, 1], [.5, .5, 1, .5, .5, 1], [2, 1, 1], [.25, .25, .25, .25, 1, .5, .5, 1], [.5, 1, .5, 1, 1], [.75, .25, 1, 2], [1, 1, 2]]
BASS = [[1, 1, 1, 1], [2, 2], [2, 1, 1], [4]]
OPEN = {'DADGAD': [62, 57, 55, 50, 45, 38], 'D': [64, 59, 55, 50, 45, 38], 'G': [62, 59, 55, 50, 43, 38]}.get(os.environ.get('TUNE'), [64, 59, 55, 50, 45, 40]); ONLY = bool(os.environ.get('ONLY')); truth = []; bar = 0
SY = lambda s: ImageFont.truetype("/System/Library/Fonts/Apple Symbols.ttf", int(s*S))
KEY = random.choice([-2, -1, 0, 1, 1, 2, 3, 4]); SH, FL = [3, 0, 4, 1, 5, 2, 6], [6, 2, 5, 1, 4, 0, 3]  # ドを0とした音名の番号
ALT = {l: 1 for l in SH[:max(0, KEY)]} | {l: -1 for l in FL[:max(0, -KEY)]}; NAT = [0, 2, 4, 5, 7, 9, 11]; BIG = float(os.environ.get('HEAD', '1'))
def spell(m):  # 実音 → (記譜の段, 変化)。記譜は1オクターブ上
    w = m+12; c = [(l, a, o) for o in range(2, 8) for l in range(7) for a in (-1, 0, 1) if (o+1)*12+NAT[l]+a == w]
    l, a, o = min(c, key=lambda q: (q[1] != ALT.get(q[0], 0), q[1] != 0, q[1]*(1 if KEY < 0 else -1))); return (o*7+l)-(4*7+2), a
def fit(s, fr):  # たいていは調に合う音を選ぶ
    c = [f for f in fr if spell(OPEN[s]+f)[1] == ALT.get((spell(OPEN[s]+f)[0]+2) % 7, 0)]; return random.choice(c if c and random.random() < .88 else fr)
YP = lambda m: y0+4*g-spell(m)[0]*g/2
def acc(x, m, used):
    k, a = spell(m); l = (k+2) % 7
    if used.get(k, ALT.get(l, 0)) != a: d.text(((x-g*1.35)*S, (YP(m))*S), {1: "♯", -1: "♭", 0: "♮"}[a], font=SY(g*2.9), anchor="mm", fill=0); used[k] = a
g, t = 13, 17; L, R = 110, W-110
def head(x, y, hollow):
    lay = Image.new("L", (80*S, 80*S), 0); q = ImageDraw.Draw(lay); c = 40*S; q.ellipse((c-g*.62*BIG*S, c-g*.46*BIG*S, c+g*.62*BIG*S, c+g*.46*BIG*S), fill=255)
    if hollow: q.ellipse((c-g*.5*S, c-g*.22*S, c+g*.5*S, c+g*.22*S), fill=0)
    lay = lay.rotate(22 if not hollow else 30, center=(c, c)); im.paste(0, (int(x*S-c), int(y*S-c)), lay)
y0 = 260
for sysn in range(5):
    ty = y0+4*g+110
    for i in range(5): line(L, y0+i*g, R, y0+i*g, 1.3)
    if not ONLY: [line(L, ty+i*t, R, ty+i*t, 1.3) for i in range(6)]
    line(L, y0, L, y0+4*g if ONLY else ty+5*t, 2); d.text(((L+22)*S, (y0+2*g)*S), "𝄞", font=SY(g*7), anchor="mm", fill=0);
    if not ONLY: d.text(((L+20)*S, (ty+2.5*t)*S), "T\nA\nB", font=F(24), anchor="mm", fill=0)
    for i, l in enumerate(SH[:KEY] if KEY > 0 else FL[:-KEY]):
        k = ([8, 5, 9, 6, 3, 7, 4] if KEY > 0 else [4, 7, 3, 6, 2, 5, 1])[i]; d.text(((L+48+i*g*.85)*S, (y0+4*g-k*g/2)*S), "♯" if KEY > 0 else "♭", font=SY(g*2.9), anchor="mm", fill=0)
    if sysn == 0: [d.text(((L+56+abs(KEY)*g*.85)*S, (y0+j*g)*S), "4", font=ImageFont.truetype("/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf", int(g*2.9*S)), anchor="mm", fill=0) for j in (1, 3)]
    n = 3; x = L+72+abs(KEY)*g*.85; bw = (R-x)/n
    for b in range(n):
        bar += 1; bx = x+b*bw; mel, bas = random.choice(MEL), random.choice(BASS); ev = {}; used = {}; last = None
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
                v, tie = ev[o]["m"]; s = random.randint(0, 2); f = fit(s, [0, 1, 2, 3, 5, 7]); nm = [(s, f)]
                if random.random() < .25: nm.append((s+1, fit(s+1, [0, 1, 2, 3])))
                if tie and last: # タイ: 前と同じ音を弧で結ぶ
                    nm = last[0]
                    for (a, b) in nm: yy = YP(OPEN[a]+b); d.arc(((last[1]+g*.7)*S, (yy+g*.45)*S, (xx-g*.7)*S, (yy+g*1.7)*S), 15, 165, fill=0, width=int(2.2*S))
                last = (nm, xx)
                if not tie: strs += nm
                stems.append((o, xx, v, nm))
            if "b" in ev[o]:
                v = ev[o]["b"][0]; lows = random.choice([[5], [4], [4, 5], [4, 5], [3]]); nb = [(s, fit(s, [0, 2, 3])) for s in lows if s not in [a for a, _ in strs]]; strs += nb; bys = []
                for (s, f) in nb: m = OPEN[s]+f; yy = YP(m); acc(xx, m, used); hx = xx-(g*1.12 if any(abs(abs(q-yy)-g/2) < .1 for q in bys) else 0); bys.append(yy); head(hx, yy, v >= 2); [line(xx-g, q, xx+g, q, 1.3) for q in [y0+4*g+j*g for j in range(1, 6)] if q <= yy+1]
                if v < 4 and bys: line(xx-g*.56, min(bys), xx-g*.56, max(bys)+3.3*g, 1.5)
            # TAB: 隣り合う弦は数字を横にずらす
            strs.sort(); off = {}
            for i, (s, f) in enumerate(strs): off[s] = t*.85 if (s-1) in off and off[s-1] == 0 and s >= 4 else 0
            for s, f in strs:
                if ONLY: continue
                X, Y = xx+off[s], ty+s*t; w = d.textlength(str(f), font=F(19))/S; d.rectangle(((X-w/2-1.5)*S, (Y-8)*S, (X+w/2+1.5)*S, (Y+8)*S), fill=255); d.text((X*S, Y*S), str(f), font=F(19), anchor="mm", fill=0)
            if strs: truth.append([bar, o, sorted([s, f] for s, f in strs)])
        grp = {}
        for (o, xx, v, nm) in stems:
            ys = [YP(OPEN[s]+f) for s, f in nm]
            for s, f in nm: acc(xx, OPEN[s]+f, used)
            for yy in ys:
                head(xx+(g*1.12 if yy == min(ys) and len(ys) > 1 and abs(max(ys)-min(ys)-g/2) < .1 else 0), yy, v >= 2)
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
        line(bx+bw, y0, bx+bw, y0+4*g, 2); ONLY or line(bx+bw, ty, bx+bw, ty+5*t, 2)
    y0 += 410
im.resize((W, H), Image.LANCZOS).save(OUT+".png"); json.dump(truth, open(OUT+"-truth.json", "w"))
