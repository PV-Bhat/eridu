"""Run from viewer with numpy, scipy and imageio-ffmpeg. Sources pinned to avoid cascading MP3 loss."""
from pathlib import Path
import subprocess as sp
import numpy as np
from scipy import signal
import imageio_ffmpeg

root = Path("public/audio/sfx")
rev = "2168c07d9a48a9161ccf7df74908a631ca70f641"
sr = 32000
ff = [imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error"]
pcm = ["-ar", str(sr), "-ac", "1", "-f", "f32le"]


def decode(data):
    return np.frombuffer(sp.check_output(ff + ["-i", "pipe:0", *pcm, "-"], input=data), "<f4")


def band(x, lo, hi):
    return signal.sosfilt(signal.butter(3, [lo, hi], "bandpass", fs=sr, output="sos"), x)


def save(name, x):
    x = band(x, 52, 8700)
    x[:320] *= np.linspace(0, 1, 320)
    x[-3200:] *= np.linspace(1, 0, 3200)**2
    x *= min(.072 / np.std(x), .61 / abs(x).max())
    p = root / (name + ".mp3")
    sp.run(ff + [*pcm, "-i", "-", "-b:a", "112k", "-y", str(p)], input=x.astype("<f4").tobytes(), check=True)
    peak = abs(decode(p.read_bytes())).max()
    assert peak < .8, (name, peak)
    return peak


original = {}
peaks = []
for path in sp.check_output(["git", "ls-tree", "-r", "--name-only", rev, "--", str(root)], text=True).splitlines():
    if not path.endswith(".mp3"):
        continue
    name = Path(path).stem
    x = decode(sp.check_output(["git", "show", rev + ":viewer/" + path]))
    bright = name in "ambient_birds_grove ambient_farmland_bed colosseum farm farm_02 flax_field granary temple".split()
    if name == "ambient_city_bed":
        # Replace the sustained 230 Hz tone with a distant, filtered crowd.
        x = decode(sp.check_output(
            ["git", "show", rev + ":viewer/public/audio/sfx/ambient_crowded_street.mp3"]))
        x = band(x, 180, 1300)
    if name in ("guild_hall", "lighthouse", "bakery", "bakery_02"):
        x = band(x, 125, 7200)
    x = band(x, 80, 3400 if bright else 7400)
    original[name] = x
    peaks.append(save(name, x))

# Irregular contact trains, stick-slip wood and damped inharmonic material modes.
for index, role in enumerate("quay rigging gull market coins cart horse tavern fountain bell smith mason lumber bakery mill kiln loom foundation grove".split()):
    for take in range(3):
        rng = np.random.default_rng(1400 + index * 10 + take)
        u = rng.uniform
        out = np.zeros(int(sr * (u(4.1, 5.3) if role in ("quay", "market", "fountain") else 3.2)))

        def layer(at, length, kind, f, amp, end=0):
            dest = out[int(at*sr):int((at+length)*sr)]
            t = np.arange(len(dest))/sr
            q = t/length
            if kind == "wash":
                y = band(rng.normal(size=len(t)), f, end)
                dest += y / (np.std(y)+1e-8) * amp * np.sin(np.pi*q)**1.7
                return
            freq = f + (end-f)*q if end else f
            phase = np.cumsum(np.broadcast_to(freq, t.shape))*2*np.pi/sr
            if kind == "wood":
                phase += .65*np.sin(2*np.pi*32*t)
            modes = (1, 2.71, 4.16) if kind == "metal" else (1, 1.53, 2.08)
            for i, ratio in enumerate(modes):
                dest += amp/(1+i)*np.sin(phase*ratio)*np.exp(-(6+i*3)*q)*np.minimum(1,t*900)
            layer(at, .019, "wash", 350, amp*.32, 4900)

        def bed(key, amp):
            src = original[key]
            y = np.interp(np.arange(len(out))*u(.89,1.08)+u(0, .28)*sr, np.arange(len(src)), src, right=0)
            out[:] += amp*y/(np.std(y)+1e-8)*np.sin(np.linspace(0,np.pi,len(out)))**.8

        if role in ("quay", "fountain"):
            bed("ambient_sea_waves" if role == "quay" else "ambient_canal_water", .13)
            for j in range(3):
                layer(.04+j*u(1,1.36), u(.8,1.7), "wash", 120, .12, u(600,1800))
            for j in range(24 if role == "quay" else 86):
                f = u(360,1250)
                layer(u(.2,3.9), u(.04,.16), "drop", f, u(.025,.12), f*1.7)
        elif role == "gull":
            for j in range(take%2+1):
                t = np.arange(int(sr*u(.45,.77)))/sr
                q = t/t[-1]
                phase = np.cumsum(u(720,910)+370*np.sin(np.pi*q**.6)-240*q+17*np.sin(80*t))*2*np.pi/sr
                start = int((.26+j*.93)*sr)
                out[start:start+len(t)] += np.sin(np.pi*q)**2*(np.sin(phase)+.26*np.sin(2*phase)+.09*np.sin(3*phase))
            layer(.05,2.7,"wash",220,.05,1100)
        elif role in ("grove","market"):
            bed("ambient_birds_grove" if role == "grove" else "ambient_crowded_street", .2)
            if role == "market":
                bed("fish_market", .075)
                layer(u(.6,2),.36,"metal",u(510,640),.21)
        elif role in ("cart","horse","rigging","mill","loom","lumber"):
            if role == "cart":
                bed("cart" if take != 1 else "cart_02", .12)
            if role == "mill":
                layer(.64,1.9,"wash",670,.14,4600)
            if role in ("rigging","cart","mill"):
                for j in range(2):
                    layer(.16+j*1.3,.96,"wood",u(185,310),.32,u(88,168))
            for j in range(3 if role in ("rigging","lumber") else 7):
                at = .14+j*(.76 if role == "lumber" else .346)+u(-.039,.039)
                layer(at,.19,"wood",u(92,185),.48)
                if role in ("horse","loom"):
                    layer(at+u(.078,.145),.11,"wood",u(235,440),.33)
                if role in ("loom","lumber"):
                    layer(at+.05,.21 if role=="loom" else .61,"wash",430,.12,2100+j%2*1400)
        elif role in ("kiln","bakery"):
            layer(.02,2.85,"wash",80,.16,680)
            for j in range(43):
                layer(u(.1,2.83),u(.009,.051),"wash",810,u(.03,.24),4600)
            if role == "bakery":
                layer(.65,.78,"wash",380,.13,2600)
                layer(1.38,.33,"wood",145,.48)
        elif role == "foundation":
            layer(.08,.72,"stone",119,.95,39)
            layer(.04,.43,"wash",64,.32,690)
            for j in range(22):
                layer(u(.18,1.19),.14,"stone",u(170,710),u(.04,.19))
        else:
            f, decay, count = dict(coins=(1520,.31,5), tavern=(590,.37,3), bell=(296,2.9,1),
                                   smith=(805,.68,3), mason=(1120,.16,5))[role]
            for j in range(count):
                at = .11+j*dict(coins=.096,smith=.71,mason=.35).get(role,.46)+u(-.04,.04)
                layer(at,decay,"metal",f*u(.82,1.12),.51)
                layer(at,.21,"wood",u(160,330),.24)
                if role == "mason":
                    layer(at+.04,.19,"wash",650,.085,4200)
            if role=="tavern":
                bed("ambient_crowded_street",.055)
        end = np.flatnonzero(abs(out)>.0005)[-1]+int(.14*sr)
        peaks.append(save(f"{role}-{take+1}",out[:end]))
print(len(original), len(peaks), max(peaks))
