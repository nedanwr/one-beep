import argparse, json, subprocess, time
from pathlib import Path
import numpy as np
from scipy.fft import dct

rate, n = 48000, 2048
h = n//2
window = np.sin(np.pi*(np.arange(2*n)+.5)/(2*n))

def measure(pcm):
    padded = np.pad(pcm,((n,n+(-len(pcm))%n),(0,0)))
    frames = np.lib.stride_tricks.sliding_window_view(padded,2*n,axis=0)[::n]
    coef = np.empty((len(frames),2,n))
    for i in range(0,len(frames),128):
        coef[i:i+128] = analyze(frames[i:i+128]*window)
    coef *= np.sqrt(2/n)
    return coef

def analyze(x):
    a,b,c,d = np.split(x,4,-1)
    return dct(np.concatenate([-c[...,::-1]-d,a-b[...,::-1]],-1),type=4,norm='ortho')

def beep_bank():
    k = np.arange(n)[:,None]
    phase = np.pi/n*(np.arange(2*n)+.5+h)*(k+.5)
    return np.cos(phase)*window

def synthesise(levels, bank):
    # Each signed level scales one whole beep. Adjacent rows overlap by half.
    out = np.empty(((len(levels)-1)*n,levels.shape[1]),dtype='<i2')
    tail = None
    for i in range(0,len(levels),256):
        batch = levels[i:i+256]
        waves = (batch.reshape(-1,n) @ bank).reshape(*batch.shape[:2],2*n)
        if i:
            out[(i-1)*n:i*n] = quantize((tail + waves[0,:,:n]).T)
        mixed = waves[:-1,:,n:] + waves[1:,:,:n]
        out[i*n:(i+len(batch)-1)*n] = quantize(mixed.transpose(0,2,1).reshape(-1,levels.shape[1]))
        tail = waves[-1,:,n:].copy()
    return out

def quantize(x):
    return np.rint(x).clip(-32768,32767).astype('<i2')

def magnitudes(values):
    # Quantise only the display data. Audio always uses the float64 coefficients.
    return np.clip(20*np.log10(np.maximum(values*np.sqrt(n/2), 1))*2, 0, 255).astype('u1')

def rebuild():
    raw = subprocess.check_output(['ffmpeg','-v','error','-i',str(recording),
                                   '-ar',str(rate),'-ac','2','-f','s16le','-'])
    source = np.frombuffer(raw, '<i2').reshape(-1,2)
    if not len(source): raise ValueError('Empty recording')
    coef = measure(source)
    measured = time.monotonic()
    bank = beep_bank()
    rebuilt = synthesise(coef,bank)[:len(source)]
    print('Beep bank and full sum',round(time.monotonic()-measured,3),'s',flush=True)
    diff = abs(rebuilt.astype(np.int32)-source)
    return source, coef, bank, rebuilt, diff

def fastlove(source, coef, bank, rebuilt, diff):
    # The page rebuilds the audio from these levels in a Web Worker.
    levels = target/'levels'
    levels.mkdir(exist_ok=True)
    chunk = 64
    def pack(name,rows):
        (levels/(str(name)+'.bin')).write_bytes(rows.astype('<f4').tobytes())
    for i in range(0,len(coef),chunk):
        pack(i//chunk,coef[i:i+chunk])
    # Levels for short passages spread evenly across the track, which the page crossfades.
    span = 2*(rate//5)
    scan = np.linspace(0,len(source)-span,44,dtype=int)
    for i,pos in enumerate(scan):
        pack('scan'+str(i),coef[pos//n:(pos+span-1)//n+2])
    info = dict(chunk=chunk,scan=scan.tolist(),file=recording.name,rate=rate,n=n,frames=len(coef),samples=diff.size,
                channels=source.shape[1],bits=source.itemsize*8,errors=int(np.count_nonzero(diff)),
                maximum=int(diff.max()),seconds=len(source)/rate)
    del diff,rebuilt

    # The first title hook, starting at the vocal pickup.
    start, end = [round(t*rate/n) for t in (71.55,79.65)]
    phrase = coef[start:end+1]
    order = np.argsort(-abs(phrase),axis=-1)
    info.update(start=start*n/rate, length=len(phrase), counts=[1,6,32,n])
    top = order[:,:,:32]
    (levels/'phrase.bin').write_bytes(np.take_along_axis(phrase,top,-1).astype('<f8').tobytes())
    (target/'phrase.bin').write_bytes(magnitudes(abs(phrase)).tobytes())
    info['strongest'] = top.tolist()

    frame = round(74.325*rate/n)-start
    row = phrase[frame,0]
    bins = order[frame,0,:6]
    info.update(slice=(start+frame)*n/rate,tones=[[int(k),row[k]] for k in bins],
                keys=bins[:2].tolist(),level=row[bins[0]])
    # Pool nearby time/frequency cells for a screen-sized map of the whole track.
    edges = np.unique(np.geomspace(1,n+1,580).astype(int))-1
    stride = (len(coef)+1999)//2000
    overview = np.array([np.maximum.reduceat(abs(coef[i:i+stride]).max(axis=(0,1)),
                                            edges[:-1]) for i in range(0,len(coef),stride)])
    # Exact bin indices for the loudest beeps in each channel at every hop.
    loud = 24
    live = np.empty((*coef.shape[:2],loud,2),dtype='<u2')
    for i in range(0,len(coef),128):
        block = abs(coef[i:i+128])
        idx = np.argpartition(block,-loud,axis=-1)[...,-loud:]
        live[i:i+128,:,:,0] = idx
        live[i:i+128,:,:,1] = magnitudes(np.take_along_axis(block,idx,-1))
    (target/'live.bin').write_bytes(live.tobytes())
    info.update(bins=edges[:-1].tolist(),columns=len(overview),loud=loud,
                tonesSummed=coef.size,nonzero=int(np.count_nonzero(coef)))
    (target/'track.bin').write_bytes(magnitudes(overview).tobytes())
    (target/'data.json').write_text(json.dumps(info))
    print(recording,info['seconds'],'s',len(coef),'frames',coef.size,'tones',
          info['samples'],'samples',info['errors'],'mismatches, max error',info['maximum'],
          'prepared in',round(time.monotonic()-started,3),'s',flush=True)

def let_it_happen(source, coef, bank, rebuilt, diff):
    info = dict(seconds=len(source)/rate, slices=len(coef), beeps=coef.size,
                samples=diff.size, mismatches=int(np.count_nonzero(diff)), maximum=int(diff.max()))
    print(info,flush=True)
    if info['maximum']:
        raise ValueError('PCM mismatch')
    del diff,rebuilt

    # The page rebuilds the audio from these levels in a Web Worker.
    (target/'levels').mkdir(exist_ok=True)
    chunk = 64
    def pack(name,rows):
        (target/'levels'/(str(name)+'.bin')).write_bytes(rows.astype('<f4').tobytes())
    for i in range(0,len(coef),chunk):
        pack(i//chunk,coef[i:i+chunk])

    # Listen to the left channel of a single window, then the stereo phrase.
    row = coef[685,0]
    (target/'levels'/'tone.bin').write_bytes(row.astype('<f8').tobytes())
    info.update(chunk=chunk,moment=685*n/rate,pitch=(np.argmax(abs(row))+.5)*rate/(2*n))

    edges = np.unique(np.geomspace(1,n+1,48).astype(int))-1
    def terrain(levels):
        power = np.sum(levels**2,axis=1)
        bands = np.add.reduceat(power,edges[:-1],axis=1)
        return np.clip(24*np.log10(1+bands),0,255).astype('u1')

    start = round(28.18*rate/n)
    phrase = coef[start:start+181]
    ranked = np.argsort(-abs(phrase),axis=-1)
    # Partial sums can land arbitrarily close to a rounding boundary.
    top = ranked[...,:64]
    (target/'levels'/'phrase.bin').write_bytes(np.take_along_axis(phrase,top,-1).astype('<f8').tobytes()
                                               +top.astype('<u2').tobytes())
    maps = []
    for count in (1,8,64,n):
        subset = np.zeros_like(phrase)
        idx = ranked[...,:count]
        np.put_along_axis(subset,idx,np.take_along_axis(phrase,idx,-1),-1)
        maps.append(terrain(subset))

    # The three-beat recurrence peaks at a lag of 69,124 samples.
    loop = round(230.26*rate)
    period = 69124
    repeats = 12
    # Interpolate the measured bands at matching positions in the cycle.
    times = loop + np.arange(repeats*34)*period/34
    levels = terrain(coef[loop//n:(loop+period*repeats)//n+2])
    grid = (np.arange(len(levels))+loop//n)*n
    cycles = np.array([np.interp(times,grid,band) for band in levels.T]).T.astype('u1')
    maps.append(cycles)
    info.update(period=period/rate,loop=loop/rate,repeats=repeats,phrase=start*n/rate,
                bands=len(edges)-1)

    # Levels for short passages spread evenly across the track, which the page crossfades.
    hop = rate//4
    scan = np.linspace(0,len(source)-2*hop,48,dtype=int)
    for i,pos in enumerate(scan):
        pack('scan'+str(i),coef[pos//n:(pos+2*hop-1)//n+2])
    lengths = [round(.72*rate)*4]*4 + [180*n]*4 + [period*repeats,49*hop,len(source)]
    info.update(scan=scan.tolist(),starts=(np.cumsum([0]+lengths)/rate).tolist())
    track = np.concatenate([terrain(coef[i:i+256]) for i in range(0,len(coef),256)])
    maps.append(track)
    (target/'bands.bin').write_bytes(np.concatenate(maps).tobytes())
    (target/'data.json').write_text(json.dumps(info))

def crazy_train(source, levels, bank, rebuilt, diff):
    info = dict(rate=rate,n=n,seconds=len(source)/rate,slices=len(levels),beeps=levels.size,
                samples=diff.size,mismatches=int(np.count_nonzero(diff)),maximum=int(diff.max()))
    print(info,flush=True)
    if info['maximum']:
        raise ValueError('PCM mismatch')
    del diff,rebuilt

    # The page rebuilds the audio from these levels in a Web Worker.
    (target/'levels').mkdir(exist_ok=True)
    chunk = 64
    def pack(name,rows):
        (target/'levels'/(str(name)+'.bin')).write_bytes(rows.astype('<f4').tobytes())
    for i in range(0,len(levels),chunk):
        pack(i//chunk,levels[i:i+chunk])
    info['chunk'] = chunk

    frame = 499
    pair = levels[frame]
    keys = np.argsort(-abs(pair))[:,:6]
    amps = np.take_along_axis(pair,keys,-1)
    info.update(moment=frame*n/rate,keys=keys.tolist(),amps=amps.tolist())

    start,end = 425,592
    riff = levels[start:end+1]
    order = np.argsort(-abs(riff))
    info.update(start=start*n/rate,length=len(riff),counts=[1,6,32,n])
    top = order[:,:,:32]
    info['strongest'] = top.tolist()
    (target/'levels'/'riff.bin').write_bytes(np.take_along_axis(riff,top,-1).astype('<f8').tobytes())
    (target/'riff.bin').write_bytes(magnitudes(abs(riff)).tobytes())

    # Levels for short passages spread evenly across the track, which the page crossfades.
    hop = rate//5
    scan = np.linspace(0,len(source)-2*hop,48,dtype=int)
    for i,pos in enumerate(scan):
        pack('scan'+str(i),levels[pos//n:(pos+2*hop-1)//n+2])
    info.update(grains=len(scan),hop=hop/rate,scan=scan.tolist())

    edges = np.unique(np.geomspace(1,n+1,280).astype(int))-1
    bands = np.maximum.reduceat(abs(levels),edges[:-1],axis=2)
    info['bins'] = edges[:-1].tolist()
    display = magnitudes(bands).tobytes()
    limit = 1024*1024
    info['parts'] = -(-len(display)//limit)
    (target/'bands').mkdir(exist_ok=True)
    for i in range(info['parts']):
        (target/'bands'/(str(i)+'.bin')).write_bytes(display[i*limit:(i+1)*limit])
    (target/'data.json').write_text(json.dumps(info))

songs = {'fastlove':fastlove,'let-it-happen':let_it_happen,'crazy-train':crazy_train}

if __name__=='__main__':
    parser = argparse.ArgumentParser(description="Rebuild a recording from one beep and write its song page's data.")
    parser.add_argument('recording',type=Path)
    parser.add_argument('slug',choices=songs,help='the song page URL, e.g. fastlove for /fastlove/')
    args = parser.parse_args()
    recording = args.recording
    target = Path(__file__).parent.parent/'public'/args.slug/'generated'
    target.mkdir(parents=True,exist_ok=True)
    started = time.monotonic()
    songs[args.slug](*rebuild())
    print('Wrote',target,flush=True)
