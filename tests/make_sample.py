"""動作確認用の楽譜(自作の練習フレーズ)とアイコンを作る。python3 tests/make_sample.py"""
import random, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
random.seed(4); TRUTH = []
W, H = 1654, 2339
def font(s): return ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", s)
REP = {3: 'start', 8: 'end'}  # 反復記号のある小節
def page(title, counts, start):
    im = Image.new("L", (W, H), 255); d = ImageDraw.Draw(im)
    if title: d.text((W/2, 90), title, font=font(52), anchor="mm", fill=0)
    y, bar = 230, start
    L, R = 110, W - 110
    for n in counts:
        g, t = 15, 19
        ty = y + 4*g + 95
        for i in range(5): d.line((L, y+i*g, R, y+i*g), fill=0, width=2)
        for i in range(6): d.line((L, ty+i*t, R, ty+i*t), fill=0, width=2)
        d.line((L, y, L, ty+5*t), fill=0, width=3)
        d.text((L+30, y+2*g), "G", font=font(60), anchor="mm", fill=0)
        d.text((L+30, ty+2.5*t), "T\nA\nB", font=font(26), anchor="mm", fill=0)
        x0 = L + 80; bw = (R - x0) / n
        for b in range(n):
            x = x0 + b*bw
            d.text((x+14, y-52), random.choice(["C","Am7","F","G7","Em","Dm7"]), font=font(30), fill=0)
            d.text((x+2, y-22), str(bar), font=font(16), fill=0); bar += 1
            for k in range(8):
                nx = x + 28 + k*(bw-40)/8; p = random.randint(0, 8); ny = y + p*g/2
                d.ellipse((nx-9, ny-7, nx+9, ny+7), fill=0)
                up = p > 4
                d.line((nx+8, ny, nx+8, ny-3.5*g) if up else (nx-8, ny, nx-8, ny+3.5*g), fill=0, width=2)
                s = random.randint(0, 5); fy = ty + s*t
                d.rectangle((nx-8, fy-9, nx+8, fy+9), fill=255)
                v = random.randint(0, 9); TRUTH.append([bar-1, k, s, v]); d.text((nx, fy), str(v), font=font(22), anchor="mm", fill=0)
                d.line((nx, ty+5*t+12, nx, ty+5*t+38), fill=0, width=2)
            for (a, c) in ((y, y+4*g), (ty, ty+5*t)): d.line((x+bw, a, x+bw, c), fill=0, width=3)
        for b in range(n):
            k = REP.get(bar - n + b)
            if not k: continue
            s = 1 if k == 'start' else -1; lx = x0 + (b if k == 'start' else b + 1)*bw
            for (a, c, e, rows) in ((y, y+4*g, g, (1, 2)), (ty, ty+5*t, t, (1, 3))):
                if s > 0: d.rectangle((lx-1, a, lx+6, c), fill=0)
                else: d.rectangle((lx-6, a, lx+1, c), fill=0)
                d.line((lx+s*12, a, lx+s*12, c), fill=0, width=2)
                for q in rows:
                    cy = a + (q+.5)*e; d.ellipse((lx+s*20-4, cy-4, lx+s*20+4, cy+4), fill=0)
        y += 400
    return im, bar
a, n = page("Practice Phrase", [4, 4, 3, 4, 4], 1)
b, _ = page("", [4, 3, 4], n)
a.save("sample/sample-1.jpg", quality=85); b.save("sample/sample-2.jpg", quality=85)
import json; json.dump(TRUTH, open('tests/sample-truth.json', 'w'))
# スマホ撮影を模した画像: 傾き・影・ぼけ・ノイズ
p = a.rotate(1.4, fillcolor=235, resample=Image.BICUBIC).filter(ImageFilter.GaussianBlur(1))
sh = Image.linear_gradient("L").rotate(90).resize((W, H)).point(lambda v: 110 + v*145//255)
from PIL import ImageChops
p = ImageChops.multiply(p, sh)
p = Image.blend(p, Image.effect_noise((W, H), 40), 0.08)
p.save("tests/photo.jpg", quality=70)
for s in (180, 192, 512):
    k = s/512; im = Image.new("RGB", (512, 512), "#21463f"); d = ImageDraw.Draw(im)
    for r in range(3):
        y = 120 + r*110; c = "#f2b84b" if r == 1 else "#f7f3ea"
        for i in range(4): d.line((90, y+i*18, 422, y+i*18), fill=c, width=6)
        d.line((93, y, 93, y+54), fill=c, width=6); d.line((419, y, 419, y+54), fill=c, width=6)
    im.resize((s, s), Image.LANCZOS).save(f"icons/icon-{s}.png")

try:
    import fitz  # 文字として記号が入ったPDF
    doc = fitz.open()
    for i in (1, 2):
        pg = doc.new_page(width=595, height=841); pg.insert_image(pg.rect, filename=f"sample/sample-{i}.jpg")
        k = 595/W
        T = [("To Coda", 800, 1380)] if i == 1 else [("D.S. al Coda", 1330, 590), ("Coda", 110, 990)]
        for (str_, x, y) in T: pg.insert_text((x*k, y*k), str_, fontsize=11, fontname="tibi")
    doc.save("tests/sample.pdf")
except ImportError: pass
