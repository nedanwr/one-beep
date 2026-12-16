const $ = q => document.querySelector(q)
const fmt = n => n.toLocaleString('en-US')
const clock = t => Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const stamp = t => clock(t)+'.'+String(Math.round(t*1000)%1000).padStart(3,'0')
const clamp = x => Math.max(0,Math.min(x,1))
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const canvas = $('canvas'), g = canvas.getContext('2d'), slider = $('input')
const ears = [...document.querySelectorAll('.ear')]
const base = '/crazy-train/generated/'
function failed(error){
  $('section p').textContent='Audio could not load. Reload the page to try again.'
  console.error(error)
}
const data = await fetch(base+'data.json').then(r=>r.json()).catch(error=>{
  failed(error)
  throw error
})
const {rate,n,keys,amps,counts,bins,slices,seconds} = data
const solo=105.520
const hz = k => ((k+.5)*rate/(2*n)).toFixed(1)+' Hz'
const level = a => (20*Math.log10(Math.abs(a)/32768)).toFixed(1)+' dBFS'
const steps = [], chapters = []
function chapter(name){
  const first=steps.length, button=document.createElement('button')
  button.innerHTML='<i></i><span>'+name+'<small></small></span>'
  button.onclick=()=>jump(first)
  $('nav').append(button)
  chapters.push({first,button})
}
function step(sound,title,caption,stats,repeat){
  const {first,button}=chapters.at(-1)
  const mark=document.createElement('b')
  button.firstChild.append(mark)
  steps.push({sound,title,caption,stats,repeat,mark,chapter:chapters.length-1,j:steps.length-first})
}
chapter('Beep')
const intro=[
  ['A single beep','This short sine wave is all we need to rebuild the song.'],
  ['Raise the pitch','Fit more waves into the same time and the note climbs.'],
  ['Half the height','The wave gets smaller. The pitch stays the same.'],
  ['Turn it upside down','Peaks become valleys. On its own, it sounds the same.'],
  ['Perfect silence','Add the upright wave. Every peak fills a valley.'],
  ['Break the silence','Delay the flipped copy by half a beep. Now you hear both.']
]
intro.forEach(([title,copy],i)=>step('wave'+i,title,copy,{
  Pitch:hz(keys[0][i?1:0]),[i>3?'Each level':'Level']:level(amps[0][0]/(i<2?1:2)),
  ...(i<3?{Length:'85.33 ms'}:i===3?{Polarity:'Inverted'}:{Delay:i===4?'0 ms':'42.67 ms'})
},.7))
chapter('Slice')
const additions=[
  ['Split the sound','Hear the strongest pitch on each side of the same guitar attack.'],
  ['A second pitch','Hear the new pair alone, then listen as it joins the first.'],
  ['A higher edge','The third beep on the right sits well above the one on the left.'],
  ['Two close pitches','Listen for the flutter as two nearby pitches meet on the right.'],
  ['More low end','A fifth pair thickens the low notes on both sides.'],
  ['Six per side','The high beep on the left gives the combined sound a sharper bite.']
]
additions.forEach(([title,copy],j)=>step('sum'+j,title,copy,{
  'New left':hz(keys[0][j]),'Slice at':stamp(data.moment),'New right':hz(keys[1][j])
},.6))
chapter('Riff')
const riffText=[
  ['The bare riff','Keep the strongest beep in each ear. A new pair starts every 42.67 ms.'],
  ['Six at a time','Overlap six pitches per side and listen for the guitar rhythm.'],
  ['The grit returns','With 32 pitches per side, the distortion starts to come through.'],
  ['The opening riff','All 2,048 pitches per side bring back the full guitar sound.']
]
counts.forEach((k,i)=>step('riff'+k,...riffText[i],{
  'Pitches per side':fmt(k),Slices:data.length,'Beeps summed':fmt(data.length*2*k)
}))
chapter('Stereo')
step('stereo','The widest split','Mute each side in turn. These four seconds have the biggest gap between channels.',
  {Start:clock(data.wide),End:clock(data.wide+4),'L − R RMS':fmt(data.sideRms)})
chapter('Track')
step('scan','Across the track','Short crossfades take you from the opening cry to the last echo.',
  {'Song time':'','Slices passed':'','Beeps passed':''})
chapter('Rebuild')
step('full','Every sample matches',fmt(data.samples)+' decoded samples checked against the sum of the beeps.',
  {'Beeps summed':fmt(data.beeps),Mismatches:data.mismatches,'Max error':data.maximum+' LSB'})
$('#proof').textContent='The '+seconds.toFixed(3)+' seconds of stereo audio contain '+fmt(slices)+' slices. We summed '+fmt(data.beeps)+' beeps and compared all '+fmt(data.samples)+' decoded 16-bit samples at 48 kHz. Zero mismatches. The largest error was zero.'
$('#info').onclick=()=>$('dialog').showModal()
const audio=new AudioContext({sampleRate:rate})
const split=audio.createChannelSplitter(2), merge=audio.createChannelMerger(2)
merge.connect(audio.destination)
const muted=[false,false]
const meters=ears.map((button,ch)=>{
  const gain=audio.createGain(), meter=audio.createAnalyser()
  meter.fftSize=1024
  split.connect(gain,ch)
  gain.connect(meter)
  meter.connect(merge,0,ch)
  button.onclick=()=>{
    muted[ch]=!muted[ch]
    const t=audio.currentTime
    const level=gain.gain.value, target=muted[ch]?0:1
    gain.gain.cancelScheduledValues(t)
    if(playing){
      gain.gain.setValueAtTime(level,t)
      gain.gain.linearRampToValueAtTime(target,t+.012)
    }
    gain.gain.setValueAtTime(target,playing?t+.012:t)
    button.setAttribute('aria-pressed',muted[ch])
    button.querySelector('.sound').setAttribute('d',muted[ch]?'M16 9l6 6m0-6-6 6':'M15 8q4 4 0 8m3-11q7 7 0 14')
    draw(position())
  }
  return {meter,values:new Float32Array(meter.fftSize)}
})
const sounds=new Map(), loading=new Map()
// Clips load this many seconds before they play.
const ahead=10
const length=name=>data.frames[name]/rate
let riff,bands,w,h,layer,figures,current=steps[0],index=0
let playing=false,offset=0,origin=0,frame,last=0,sources=[],bus,start,end,session=0
function stop(){
  session++
  cancelAnimationFrame(frame)
  const now=audio.currentTime
  if(bus){
    const level=bus.gain.value
    bus.gain.cancelScheduledValues(now)
    bus.gain.setValueAtTime(level,now)
    bus.gain.linearRampToValueAtTime(0,now+.008)
    sources.forEach(s=>s.stop(now+.009))
    sources=[]
    bus=null
  }
}
async function play(){
  const run=++session
  start=origin=audio.currentTime+.012-offset
  end=start+offset
  bus=audio.createGain()
  bus.connect(split)
  frame=requestAnimationFrame(tick)
  let at=0,first=true
  try{
    // Schedule ahead so drawing a new canvas never holds up the next sound.
    for(const step of steps.slice(index)){
      for(const [j,name] of step.clips.entries()){
        const next=at+(step.repeat||length(name))
        if(at+length(name)>offset){
          const wait=start+at-ahead-audio.currentTime
          if(wait>0)await new Promise(done=>setTimeout(done,wait*1000))
          if(run!==session)return
          if(step.chapter===5)for(const key of loading.keys())if(key.startsWith('full')&&+key.slice(4)<j-1){
            loading.delete(key)
            sounds.delete(key)
          }
          const buffer=await load(name)
          if(run!==session)return
          // If a clip arrives late, hold the clock until it can start.
          const due=start+Math.max(at,offset)
          const late=audio.currentTime<due?0:audio.currentTime+.012-due
          start+=late
          origin+=late
          const begin=due+late
          if(first&&offset||late){
            bus.gain.setValueAtTime(0,begin)
            bus.gain.linearRampToValueAtTime(1,begin+.005)
          }
          first=false
          const source=audio.createBufferSource()
          source.buffer=buffer
          source.connect(bus)
          source.onended=()=>sources=sources.filter(s=>s!==source)
          source.start(begin,Math.max(0,offset-at))
          sources.push(source)
          end=start+next
        }
        at=next
      }
    }
    end=Infinity
  }catch(error){
    if(run!==session)return
    offset=position()
    stop()
    playing=false
    state()
    failed(error)
  }
}
function position(){
  return playing?Math.min(current.duration,Math.max(offset,Math.min(audio.currentTime,end)-origin)):offset
}
function syncStep(){
  let next=index
  while(next<steps.length-1&&Math.min(audio.currentTime,end)>=origin+steps[next].duration){
    origin+=steps[next].duration
    next++
  }
  if(next!==index)show(next)
}
function tick(now){
  syncStep()
  const t=position()
  if(index===steps.length-1&&t>=current.duration){
    stop()
    offset=t
    playing=false
    state()
    return
  }
  if(!reduced.matches||now-last>200){draw(t);last=now}
  frame=requestAnimationFrame(tick)
}
function state(){
  $('#play').setAttribute('aria-label',playing?'Pause':'Play')
  $('#play path').setAttribute('d',playing?'M5 4h5v16H5zm9 0h5v16h-5z':'M6 3v18l15-9z')
  draw(offset)
}
function toggle(){
  audio.resume()
  if(playing)syncStep()
  offset=position()
  stop()
  playing=!playing
  if(playing&&offset>=current.duration)offset=0
  state()
  if(playing)play()
}
function show(i){
  index=i
  current=steps[i]
  offset=0
  const {chapter,j,title,caption,stats}=current
  $('section h2').textContent=title
  $('section p').textContent=caption
  $('dl').innerHTML=Object.entries(stats).map(([name,value])=>'<div><dt>'+name+'</dt><dd>'+value+'</dd></div>').join('')
  figures=document.querySelectorAll('dd')
  chapters.forEach(({button},c)=>{
    button.setAttribute('aria-current',c===chapter)
    const count=button.firstChild.childElementCount
    button.querySelector('small').textContent=c===chapter&&count>1?(j+1)+'/'+count:''
  })
  steps.forEach(({mark},k)=>mark.className=k<i?'past':k===i?'current':'')
  $('#timeline').hidden=chapter!==5
  canvas.setAttribute('aria-label',[
    'The sine wave over time, with the sum drawn in white when two waves overlap.',
    'Left and right pitches added in order, with the combined waveform below each stack.',
    'Left and right pitches of the riff. Time runs down toward you, bass at the centre.',
    'Each channel plots its samples against the same signal a quarter millisecond earlier.',
    'Left and right pitch levels through the recording, opening at the centre and spreading out in time.',
    'A moving spectrum for each channel. Bass is at the centre, high pitches at the edges.'
  ][chapter])
  resize()
}
function jump(i){
  stop()
  show(i)
  state()
  if(playing)play()
}
function seek(){
  stop()
  offset=Number(slider.value)
  if(offset>=seconds)playing=false
  state()
  if(playing)play()
}
async function bytes(name){
  const res=await fetch(base+name)
  if(!res.ok)throw Error(name+' '+res.status)
  return res.arrayBuffer()
}
function load(name){
  // Read the s16 PCM after the generator's fixed 44-byte header, so positive peaks
  // are divided by 32768 like every other sample.
  if(!loading.has(name))loading.set(name,bytes(name+'.wav').then(b=>{
    const samples=new Int16Array(b,44)
    const buffer=audio.createBuffer(2,samples.length/2,rate)
    for(let ch=0;ch<2;ch++){
      const out=buffer.getChannelData(ch)
      for(let i=0;i<out.length;i++)out[i]=samples[2*i+ch]/32768
    }
    sounds.set(name,buffer)
    return buffer
  }))
  return loading.get(name)
}
async function init(){
  // Load only the clips the canvas draws. The rest load as playback reaches them.
  const drawn=[...steps.filter(s=>s.chapter<2||s.chapter===3).map(s=>s.sound),...keys[0].map((_,j)=>'tone'+j)]
  await Promise.all([...drawn.map(load),document.fonts.ready,
    bytes('riff.bin').then(b=>riff=new Uint8Array(b)),bytes('bands.bin').then(b=>bands=new Uint8Array(b))])
  for(const s of steps){
    const clip=s.sound
    if(s.chapter===5)s.clips=Array.from({length:data.parts},(_,i)=>'full'+i)
    else if(s.chapter===3)s.clips=[clip,clip,clip]
    else if(s.chapter===1){
      s.clips=['tone'+s.j,clip,clip]
      if(s.j===keys[0].length-1)s.clips.push(clip)
    }else if(s.chapter===0)s.clips=[clip,clip,clip]
    else s.clips=[clip]
    s.duration=s.clips.reduce((sum,name)=>sum+(s.repeat||length(name)),0)
  }
  slider.max=seconds
  $('time:last-of-type').textContent=clock(seconds)
  $('#rail').style.setProperty('--solo','calc(7px + (100% - 14px) * '+solo/seconds+')')
  $('#solo').onclick=()=>{
    audio.resume()
    slider.value=solo
    playing=true
    seek()
  }
  slider.oninput=seek
  $('#play').onclick=toggle
  $('#prev').onclick=()=>jump(Math.max(0,index-1))
  $('#next').onclick=()=>jump((index+1)%steps.length)
  document.addEventListener('keydown',e=>{
    if($('dialog').open||e.altKey||e.metaKey||e.ctrlKey)return
    if(e.code==='Space'){
      e.preventDefault()
      if(!e.repeat)toggle()
    }
    if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return
    e.preventDefault()
    const dir=e.key==='ArrowRight'?1:-1
    if(e.target===slider){
      slider.value=Number(slider.value)+5*dir
      seek()
    }else $(dir===1?'#next':'#prev').click()
  })
  jump(0)
  new ResizeObserver(resize).observe(canvas)
  $('header').inert=$('#transport').inert=$('nav').inert=false
}

const ivory='#fff0d6', fire='#ff521a', gold='#ffba66', grey='#cbbbad'
const colors=[fire,gold]
const channel=(name,ch=0)=>sounds.get(name).getChannelData(ch)
const logPitch=k=>Math.log(1+k/4)/Math.log(1+n/4)
function line(x,y,X,Y,color,width=1){
  g.beginPath();g.moveTo(x,y);g.lineTo(X,Y)
  g.strokeStyle=color;g.lineWidth=width;g.stroke()
}
function text(str,x,y,size=14,color=ivory,align='center'){
  g.font='500 '+size+'px "Helvetica Neue",Arial,sans-serif'
  g.textBaseline='middle';g.textAlign=align;g.fillStyle=color
  g.fillText(str,x,y)
}
function glow(x,y,r,color){
  const fill=g.createRadialGradient(x,y,0,x,y,r)
  fill.addColorStop(0,color);fill.addColorStop(1,'transparent')
  g.fillStyle=fill;g.fillRect(x-r,y-r,r*2,r*2)
}
function trace(samples,x,y,width,scale,color,weight=1.4){
  g.beginPath()
  for(let i=0;i<samples.length;i++)g.lineTo(x+width*i/(samples.length-1),y-samples[i]*scale)
  g.strokeStyle=color;g.lineWidth=weight;g.stroke()
}
let seed
function random(){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  return seed/4294967296
}
function currentWave(samples,x,y,width,scale,color){
  const points=Math.round(width*2), spread=Math.min(width*.055,h*.11)
  g.save()
  g.lineCap='round'
  g.globalCompositeOperation='lighter'
  const at=i=>y-samples[Math.round(i/points*(samples.length-1))]*scale
  for(let i=1;i<=18;i++){
    trace(samples,x,y,width,scale,i<4?'#ff330019':'#dc1f0004',spread*(i/11)**1.35)
  }
  for(let j=0;j<100;j++){
    const f=(j+1)/100, freq=2+random()*4, phase=random()*19
    let dx=0,dy=0
    g.beginPath()
    for(let i=0;i<=points;i++){
      const t=i/points,u=t*freq*30+phase,a=spread*Math.sin(Math.PI*t)**.66*f
      dx=dx*.93+random()-.5
      dy=dy*.93+random()-.5
      const curl=Math.sin(u*.39+Math.sin(u*.13)*3+f*9)+.38*Math.sin(u*1.7+phase)
      g.lineTo(x+t*width+a*(.28*curl+.13*dx),at(i)+a*(.56*Math.cos(u*.2)+.32*dy+.38*curl))
    }
    g.strokeStyle=j%9===0?'#ff6e2442':j%3===0?'#fa31001c':'#aa100012'
    g.lineWidth=j%6===0?1.1:.62;g.stroke()
  }
  for(let i=0;i<width*13;i++){
    const t=random(),py=at(Math.round(t*points)),px=x+width*t
    const a=spread*Math.sin(t*Math.PI)**.8
    const r=random()**3,sign=random()>.52?1:-1
    const len=r*a*(.5+random()*1.7),s=a*(random()-.5)
    g.fillStyle=i%8?'#ed310098':'#ffab68ce'
    const X=px+s+len*.35,Y=py+len*sign
    const size=.32+random()**5*1.65
    g.fillRect(X,Y,size,size)
    if(i%12===0)line(X,Y,X+len*.11,Y+len*.18*sign,'#ff440090',size*.45)
  }
  let rough=0
  for(let i=0;i<points;i++){
    rough=rough*.81+random()-.5
    const a=spread*Math.sin(i/points*Math.PI)**.7
    const px=x+width*i/points,py=at(i),dy=a*rough*.82
    g.beginPath();g.moveTo(px,py)
    g.lineTo(px+.25*dy+random()*3,py+dy*.65)
    g.lineTo(px+.22*dy+random()*2,py+dy)
    g.strokeStyle=i%7?'#fd3a0055':'#ff9c4799';g.lineWidth=.8;g.stroke()
  }
  trace(samples,x,y,width,scale,color,Math.max(2,spread*.12))
  trace(samples,x,y,width,scale,ivory,1.65)
  g.restore()
}
function beep(){
  const samples=channel(current.sound),mid=h*.49
  const x=w*.054, width=w-2*x
  const scale=h*.377*32768/amps[0][0]
  line(0,mid,w,mid,'#d8886455')
  for(let i=0;i<=64;i++){
    const px=x+i*width/64,sz=i%8===0?5:2
    line(px,mid-sz,px,mid+sz,'#ecaa7f70')
  }
  if(index>=3){
    const size=index===5?width*2/3:width
    trace(channel('wave2'),x,mid,size,scale,gold,2)
    if(index>=4)trace(channel('wave3'),x+width-size,mid,size,scale,fire,2)
  }
  if(index===4){
    line(x,mid,x+width,mid,ivory,2)
    text('0',x-10,mid-14)
  }else currentWave(samples,x,mid,width,scale,fire)
}
function sides(drawSide){
  for(let ch=0;ch<2;ch++){
    g.save()
    g.beginPath();g.rect(ch*w/2,0,w/2,h);g.clip()
    drawSide(ch,ch?1:-1)
    g.restore()
  }
}
function slice(){
  const inset=w*.043, gap=w<640?10:w*.022
  const row=h*.64/6,scale=row*.39*32768/amps[0][0]
  sides(ch=>{
    const left=ch?w/2+gap:inset, width=w/2-gap-inset
    const label=w<640?39:Math.min(105,w*.1)
    const x=left+(ch?0:label),color=ch?'#ffba71':'#ff764a'
    for(let i=0;i<6;i++){
      const y=row*(i+.92)
      line(x,y,x+width-label,y,'#e8ad8835')
      if(i>current.j)continue
      const now=i===current.j
      trace(channel('tone'+i,ch),x,y,width-label,scale,now?ivory:color,now?1.9:1.2)
    }
    const y=h*.84
    line(left,y,left+width,y,'#f678412e')
    const sum=channel(current.sound,ch)
    const amp=h*.121/Math.max(...sum.map(Math.abs))
    for(const [c,size] of [['#e2231220',13],['#ff450036',6],[color,2.6],[ivory,1]])trace(sum,left,y,width,amp,c,size)
  })
  line(w*.5,h*.06,w*.5,h*.97,'#c78c7350')
}
const heat=['#701213','#ab1810','#df2a10','#ff4214','#ff6f21','#ff9942','#ffd694','#ffefd0']
function rails(){
  const count=counts[current.j],rows=data.length
  sides((ch,dir)=>{
    for(let j=0;j<=8;j++){
      const a=(.018+.44*j/8)*dir
      line(w*(.5+.15*a),h*.07,w*(.5+a),h*.95,'#cd6b462b')
    }
    g.globalCompositeOperation='lighter'
    for(let i=0;i<rows;i++){
      const t=i/(rows-1),z=.15+.85*t**1.45,y=h*(.07+.88*t**1.45)
      const offset=(i*2+ch)*n
      for(let k=0;k<count;k++){
        const bin=count===n?k:data.strongest[i][ch][k]
        const v=logPitch(bin),value=riff[offset+bin]
        if(value<109)continue
        const a=clamp((value-105)/95),x=w*(.5+dir*z*(.018+.44*v))
        const width=(w<650?2:3)*z*(count===1?2:count===6?1.25:count===32?.8:.54)
        const lift=h*(.015+.08*z)*a**3
        g.globalAlpha=(count===n?.24:count===32?.42:.7)*a**1.8
        line(x,y,x+dir*lift*.24,y-lift,heat[Math.floor(7*a)],width)
        g.globalAlpha=(count===n?.21:.9)*a**2
        g.fillStyle=count===n?fire:gold
        g.fillRect(x-width,y-lift,width*2,1.7)
        if(k<6&&count!==n)glow(x,y-lift,z*16,'#ff3d0077')
      }
    }
  })
}
function stereo(t){
  const buffer=sounds.get('stereo')
  const live=t!==undefined
  const stop=live?Math.floor(t*rate)%buffer.length:buffer.length
  const start=live?Math.max(12,stop-2200):12
  sides((ch,dir)=>{
    const samples=buffer.getChannelData(ch)
    const x=w*(.5+dir*.238),y=h*.51,rx=w*.204,ry=Math.min(h*.42,rx*1.45)
    if(!live){
      line(x-rx,y,x+rx,y,'#f8c2a639')
      line(x,y-ry,x,y+ry,'#f8c2a639')
    }
    g.globalCompositeOperation='lighter'
    const exposure=clamp((rx*ry/52000)**.7)
    for(let j=start;j<stop;j+=live?12:24){
      g.beginPath()
      for(let i=j;i<Math.min(stop,j+12);i++){
        g.lineTo(x+dir*rx*samples[i],y-ry*samples[i-12])
      }
      g.lineWidth=live?1.25:.7
      g.globalAlpha=live?.62*(j-start)/2200:(.028+.08*exposure)
      g.strokeStyle=live?gold:j%120===0?'#ff7936':'#fa2406'
      g.stroke()
    }
  })
}
function track(){
  const stride=Math.ceil(slices/(w*.5))
  sides((ch,dir)=>{
    g.globalCompositeOperation='lighter'
    for(let i=0;i<slices;i+=stride){
      const x=w*(.5+dir*(.008+.44*i/slices))
      for(let j=0;j<bins.length;j++){
        let peak=0
        for(let k=i;k<Math.min(slices,i+stride);k++)peak=Math.max(peak,bands[(k*2+ch)*bins.length+j])
        const a=clamp((peak-115)/84)
        if(!a)continue
        const y=h*(.91-.79*logPitch(bins[j]))
        g.globalAlpha=Math.max(.36,Math.min(.66,h/590))*a**2.75
        g.fillStyle=heat[Math.floor(a*5)]
        g.fillRect(x,y,1.05,Math.max(1.3,h*.006))
      }
    }
  })
}
function wings(t){
  const pos=t*rate/n,now=Math.floor(pos)
  const span=Math.min(88,Math.ceil(h*.23))
  const still=reduced.matches
  const first=still?Math.floor(now/span)*span:Math.min(slices-span-1,now-10)
  const blend=still?0:pos-now
  sides((ch,dir)=>{
    g.globalCompositeOperation='lighter'
    for(let row=span;row>=0;row--){
      const i=first+row
      if(i<0||i>=slices)continue
      const z=(row-blend)/span,base=(i*2+ch)*bins.length
      const live=i===now
      g.beginPath()
      for(let k=0;k<bins.length;k++){
        const v=logPitch(bins[k]),a=clamp((bands[base+k]-92)/106)
        const x=w*(.5+dir*(.012+(.46-.24*z)*v))
        const y=h*(.96-.32*z-(.46-.15*z)*v**1.65-a**3*.40)
        g.lineTo(x,y)
      }
      g.globalAlpha=live?1:Math.min(1,.35+w/1700)*(.17+.48*(1-z)**2)
      g.strokeStyle=live?ivory:heat[Math.floor(5*clamp(1-z))]
      g.lineWidth=live?2:1
      g.stroke()
    }
  })
}
function redraw(){
  seed=88
  g.clearRect(0,0,w,h)
  if(current.chapter===0)beep()
  else if(current.chapter===1)slice()
  else if(current.chapter===2)rails()
  else if(current.chapter===3)stereo()
  else if(current.chapter===4)track()
  layer=document.createElement('canvas')
  layer.width=canvas.width;layer.height=canvas.height
  layer.getContext('2d').drawImage(canvas,0,0)
  draw(position())
}
function draw(t){
  const {chapter,repeat,duration,mark}=current,p=clamp(t/duration)
  mark.style.setProperty('--done',p*100+'%')
  g.clearRect(0,0,w,h)
  if(chapter!==5)g.drawImage(layer,0,0,w,h)
  if(chapter<2&&playing&&!reduced.matches){
    const u=t%repeat/repeat, x=w*(u*1.45-.1)
    const y=chapter===0?0:t<repeat?h*.64*(current.j+.42)/6:h*.68
    const height=chapter===0?h:t<repeat?h*.64/6:h*.32
    const grad=g.createLinearGradient(x-w*.1,0,x+w*.1,0)
    grad.addColorStop(0,'transparent');grad.addColorStop(.5,'#fff7b9cc');grad.addColorStop(1,'transparent')
    g.globalCompositeOperation='source-atop'
    g.fillStyle=grad;g.fillRect(x-w*.1,y,w*.2,height)
    g.globalCompositeOperation='source-over'
  }
  if(chapter===3&&!reduced.matches)stereo(t)
  if(chapter===2){
    const y=h*(.07+.88*p**1.45)
    const dx=w*(.15+.85*p**1.45)*.458
    line(w/2-dx,y,w/2+dx,y,'#140600',4)
    line(w/2-dx,y,w/2+dx,y,ivory,1.5)
  }
  if(chapter===4){
    const progress=clamp((t/data.hop-1)/(data.grains-1))
    const pos=Math.floor(progress*slices)
    figures[0].textContent=clock(progress*seconds)
    figures[1].textContent=fmt(pos)
    figures[2].textContent=fmt(pos*2*n)
    for(const dir of [-1,1]){
      const x=w*(.5+dir*(.008+.44*progress))
      line(x,h*.08,x,h*.94,ivory,1.5)
    }
  }
  if(chapter===5){
    wings(t)
    $('time').textContent=clock(t)
    slider.value=t
    slider.style.setProperty('--pos',p*100+'%')
    slider.setAttribute('aria-valuetext',clock(t))
  }
  if(muted.some(Boolean)){
    g.globalCompositeOperation='destination-out'
    g.fillStyle='#000d'
    if(chapter===0){
      if(muted.every(Boolean))g.fillRect(0,0,w,h)
    }else{
      if(muted[0])g.fillRect(0,0,w/2,h)
      if(muted[1])g.fillRect(w/2,0,w/2,h)
    }
    g.globalCompositeOperation='source-over'
  }
  if(chapter===1){
    for(let ch=0;ch<2;ch++){
      for(let i=0;i<=current.j;i++){
        const pitch=hz(keys[ch][i])
        text(w<640?pitch.split(' ')[0]:pitch,ch?w*.957:w*.043,h*.64*(i+.92)/6,
          w<640?12:Math.min(18,w*.016+2),i===current.j?ivory:grey,ch?'right':'left')
      }
    }
  }
  meters.forEach(({meter,values},ch)=>{
    let peak=0
    if(playing&&!muted[ch]){
      meter.getFloatTimeDomainData(values)
      for(const v of values)peak=Math.max(peak,Math.abs(v))
    }
    ears[ch].style.setProperty('--vu',Math.sqrt(peak)*100+'%')
  })
}
function resize(){
  const rect=canvas.getBoundingClientRect()
  w=rect.width;h=rect.height
  const dpr=Math.min(2,devicePixelRatio)
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
  g.setTransform(dpr,0,0,dpr,0,0)
  redraw()
}
init().catch(failed)
