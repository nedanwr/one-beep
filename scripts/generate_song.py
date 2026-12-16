import argparse, json, subprocess, wave, time
from pathlib import Path
import numpy as np
from scipy.fft import dct

rate, n = 48000, 2048
h = n//2
window = np.sin(np.pi*(np.arange(2*n)+.5)/(2*n))
# Cloudflare Pages serves files of at most 25 MiB.
largest = 25*2**20

def encode(name, pcm):
    with wave.open(str(target/(name+'.wav')),'wb') as out:
        out.setparams((2,2,rate,0,'NONE',''))
        out.writeframes(pcm.tobytes())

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
    parts = -(-rebuilt.nbytes//(largest-44))
    for i,part in enumerate(np.array_split(rebuilt,parts)):
        encode('full'+str(i),part)
    # Crossfade short grains sampled evenly across the reconstructed track.
    hop = rate//5
    count = 44
    span = 2*hop
    scan = np.zeros(((count-1)*hop+span,2))
    fade = np.sin(np.pi*np.arange(span)/span)**2
    for i,pos in enumerate(np.linspace(0,len(rebuilt)-span,count,dtype=int)):
        scan[i*hop:i*hop+span] += rebuilt[pos:pos+span]*fade[:,None]
    encode('scan',quantize(scan))
    info = dict(file=recording.name,rate=rate,n=n,frames=len(coef),samples=diff.size,
                channels=source.shape[1],bits=source.itemsize*8,errors=int(np.count_nonzero(diff)),
                maximum=int(diff.max()),seconds=len(source)/rate,parts=parts)
    del diff,rebuilt

    # The first title hook, starting at the vocal pickup.
    start, end = [round(t*rate/n) for t in (71.55,79.65)]
    phrase = coef[start:end+1]
    order = np.argsort(-abs(phrase),axis=-1)
    info.update(start=start*n/rate, length=len(phrase), counts=[1,6,32,n])
    for k in info['counts']:
        partial = np.zeros_like(phrase)
        idx = order[...,:k]
        np.put_along_axis(partial,idx,np.take_along_axis(phrase,idx,-1),-1)
        encode(str(k),synthesise(partial,bank))
    (target/'phrase.bin').write_bytes(magnitudes(abs(phrase)).tobytes())
    info['strongest'] = order[:,:,:info['counts'][-2]].tolist()

    frame = round(74.325*rate/n)-start
    row = phrase[frame,0]
    bins = order[frame,0,:6]
    info.update(slice=(start+frame)*n/rate,tones=[])
    def tone(k,amp):
        return bank[k]*amp
    def save(name,y):
        encode(name,np.repeat(quantize(y)[:,None],2,axis=1))
    total = np.zeros(2*n)
    for j,k in enumerate(bins):
        amp = row[k]
        info['tones'].append([int(k),amp])
        component = tone(k,amp)
        total += component
        save('tone'+str(j),component)
        save('sum'+str(j),total)
    first, second = map(int,bins[:2])
    level = info['tones'][0][1]
    info.update(keys=[first,second],level=level)
    a = tone(second,level/2)
    for i,y in enumerate([tone(first,level),2*a,a,-a,a-a,np.pad(a,(0,n))-np.pad(a,(n,0))]):
        save('beep'+str(i),y)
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

    clips = []

    # Listen to the left channel of a single window, then the stereo phrase.
    row = coef[685,0]
    order = np.argsort(-abs(row))
    info.update(moment=685*n/rate, pitch=(order[0]+.5)*rate/(2*n), waves=[])
    for count in (1,2,8,n):
        bins = order[:count]
        tone = quantize(row[bins] @ bank[bins])
        info['waves'].append(tone.tolist())
        beat = np.zeros((round(.72*rate),2),dtype='<i2')
        beat[:len(tone)] = tone[:,None]
        clips.append(np.tile(beat,(4,1)))

    def excerpt(pcm):
        audio = pcm.copy()
        fade = np.linspace(0,1,480)[:,None]
        audio[:480] = quantize(audio[:480]*fade)
        audio[-480:] = quantize(audio[-480:]*fade[::-1])
        clips.append(audio)

    edges = np.unique(np.geomspace(1,n+1,48).astype(int))-1
    def terrain(levels):
        power = np.sum(levels**2,axis=1)
        bands = np.add.reduceat(power,edges[:-1],axis=1)
        return np.clip(24*np.log10(1+bands),0,255).astype('u1')

    start = round(28.18*rate/n)
    phrase = coef[start:start+181]
    ranked = np.argsort(-abs(phrase),axis=-1)
    maps = []
    for count in (1,8,64,n):
        subset = np.zeros_like(phrase)
        idx = ranked[...,:count]
        np.put_along_axis(subset,idx,np.take_along_axis(phrase,idx,-1),-1)
        excerpt(synthesise(subset,bank))
        maps.append(terrain(subset))

    # The three-beat recurrence peaks at a lag of 69,124 samples.
    loop = round(230.26*rate)
    period = 69124
    repeats = 12
    excerpt(rebuilt[loop:loop+period*repeats])
    # Interpolate the measured bands at matching positions in the cycle.
    times = loop + np.arange(repeats*34)*period/34
    levels = terrain(coef[loop//n:(loop+period*repeats)//n+2])
    grid = (np.arange(len(levels))+loop//n)*n
    cycles = np.array([np.interp(times,grid,band) for band in levels.T]).T.astype('u1')
    maps.append(cycles)
    info.update(period=period/rate,loop=loop/rate,repeats=repeats,phrase=start*n/rate,
                bands=len(edges)-1)

    hop = rate//4
    scan = np.zeros((49*hop,2))
    fade = np.sin(np.pi*np.arange(2*hop)/(2*hop))**2
    for i,pos in enumerate(np.linspace(0,len(rebuilt)-2*hop,48,dtype=int)):
        scan[i*hop:(i+2)*hop] += rebuilt[pos:pos+2*hop]*fade[:,None]
    clips.append(quantize(scan))
    clips.append(rebuilt)
    info['starts'] = (np.cumsum([0]+list(map(len,clips)))/rate).tolist()
    # Short parts keep seeking quick, far below the host's file size limit.
    journey = np.concatenate(clips)
    chunk = 10*rate
    for i in range(0,len(journey),chunk):
        encode('journey'+str(i//chunk),journey[i:i+chunk])
    info.update(chunk=chunk/rate,parts=-(-len(journey)//chunk))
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
    # The page reads clip lengths from data.json, so it can load each clip when it plays.
    frames = {}
    def save(name, pcm):
        encode(name,pcm)
        frames[name] = len(pcm)
    # Short parts let the page start and seek without loading the whole rebuild.
    chunk = 10*rate
    for i in range(0,len(rebuilt),chunk):
        save('full'+str(i//chunk),rebuilt[i:i+chunk])
    info['parts'] = -(-len(rebuilt)//chunk)

    frame = 499
    pair = levels[frame]
    keys = np.argsort(-abs(pair))[:,:6]
    amps = np.take_along_axis(pair,keys,-1)
    info.update(moment=frame*n/rate,keys=keys.tolist(),amps=amps.tolist())
    total = np.zeros((2,2*n))
    for j in range(keys.shape[1]):
        tone = amps[:,j,None]*bank[keys[:,j]]
        total += tone
        save('tone'+str(j),quantize(tone.T))
        save('sum'+str(j),quantize(total.T))

    low,high = bank[keys[0,:2]]*amps[0,0]
    a = high/2
    for j,y in enumerate([low,high,a,-a,a-a,np.pad(a,(0,n))-np.pad(a,(n,0))]):
        save('wave'+str(j),np.repeat(quantize(y)[:,None],2,axis=1))

    def excerpt(name,pcm):
        clip = pcm.copy()
        fade = np.linspace(0,1,480)[:,None]
        clip[:480] = quantize(clip[:480]*fade)
        clip[-480:] = quantize(clip[-480:]*fade[::-1])
        save(name,clip)

    start,end = 425,592
    riff = levels[start:end+1]
    order = np.argsort(-abs(riff))
    info.update(start=start*n/rate,length=len(riff),counts=[1,6,32,n])
    for k in info['counts']:
        part = np.zeros_like(riff)
        idx = order[...,:k]
        np.put_along_axis(part,idx,np.take_along_axis(riff,idx,-1),-1)
        excerpt('riff'+str(k),synthesise(part,bank))
    info['strongest'] = order[:,:,:32].tolist()
    (target/'riff.bin').write_bytes(magnitudes(abs(riff)).tobytes())

    # Find the four consecutive whole seconds with the highest L-R energy.
    seconds = rebuilt[:len(rebuilt)//rate*rate].reshape(-1,rate,2).astype(float)
    side = seconds[:,:,0]-seconds[:,:,1]
    power = np.mean(side**2,axis=1)
    wide = int(np.convolve(power,np.ones(4),'valid').argmax())
    info.update(wide=wide,sideRms=round(float(np.sqrt(power[wide:wide+4].mean()))))
    excerpt('stereo',rebuilt[wide*rate:(wide+4)*rate])

    hop = rate//5
    grains = 48
    scan = np.zeros(((grains+1)*hop,2))
    fade = np.sin(np.pi*np.arange(2*hop)/(2*hop))**2
    for i,pos in enumerate(np.linspace(0,len(rebuilt)-2*hop,grains,dtype=int)):
        scan[i*hop:(i+2)*hop] += rebuilt[pos:pos+2*hop]*fade[:,None]
    save('scan',quantize(scan))
    info.update(grains=grains,hop=hop/rate)

    edges = np.unique(np.geomspace(1,n+1,280).astype(int))-1
    bands = np.maximum.reduceat(abs(levels),edges[:-1],axis=2)
    info['bins'] = edges[:-1].tolist()
    info['frames'] = frames
    (target/'bands.bin').write_bytes(magnitudes(bands).tobytes())
    (target/'data.json').write_text(json.dumps(info))

songs = {'fastlove':fastlove,'let-it-happen':let_it_happen,'crazy-train':crazy_train}

if __name__=='__main__':
    parser = argparse.ArgumentParser(description="Rebuild a recording from one beep and write its song page's data and audio.")
    parser.add_argument('recording',type=Path)
    parser.add_argument('slug',choices=songs,help='the song page URL, e.g. fastlove for /fastlove/')
    args = parser.parse_args()
    recording = args.recording
    target = Path(__file__).parent.parent/'public'/args.slug/'generated'
    target.mkdir(parents=True,exist_ok=True)
    started = time.monotonic()
    songs[args.slug](*rebuild())
    print('Wrote',target,flush=True)
