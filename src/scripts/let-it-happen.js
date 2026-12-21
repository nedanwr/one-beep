const $ = s => document.querySelector(s)
let audio
const canvas = $('canvas')
const base = '/let-it-happen/generated/'
const g = canvas.getContext('2d')
const slider = $('input'), marker = $('#marker')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const ink = '#36152b', paper = '#ffedb7'
const palette = [ink,'#802249','#d8225b','#ff5078','#ff9fa6','#ffce77','#ff922a','#ff5217','#e62520']
const clock = t => Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const fmt = value => value.toLocaleString('en-US')
const clamp = x => Math.max(0,Math.min(1,x))
const chapters = ['Beep','Slice','Phrase','Loop','Track','Rebuild']
const first = [0,1,4,8,9,10]
const steps = [
  ['One sine beep','First, a low beep. We’ll shift its pitch and stack copies to rebuild the song.'],
  ['Two pitches','A higher beep joins the bass. Both fit inside the same 85 milliseconds.'],
  ['Eight pitches','Six more beeps roughen the edges of the wave.'],
  ['One whole slice'],
  ['One pitch per ear','Overlap the slices. Keep only the strongest pitch in each ear.'],
  ['Eight pitches per ear','Listen for a melody taking shape above the bass.'],
  ['64 pitches per ear','The softer notes and the snap of the drums come through.'],
  ['The full phrase','Now all 2,048 pitches overlap every 42.67 milliseconds in each ear.'],
  ['Stuck in a loop','At 3:50 the music sticks. Follow three beats per row until the pattern breaks.'],
  ['The whole track','Sweep through 48 short clips from the rebuild, from the opening to the fade.'],
  ['The full rebuild']
]
let data, maps, tile, index = 0, chapter = 0, w, h, scale, frame, last = 0, art
const buttons = chapters.map((name,i)=>{
  const button = document.createElement('button')
  button.innerHTML = '<b>'+(i+1)+'</b>'+name
  button.onclick = ()=>jump(first[i])
  if(i){
    const line = document.createElement('i')
    line.style.setProperty('--pos',i-.5)
    $('nav').append(line)
  }
  $('nav').append(button)
  return button
})

function stroke(color,width=1){
  g.strokeStyle=color
  g.lineWidth=width
  g.stroke()
}
function label(str,x,y,align='center'){
  g.font='600 '+Math.max(12,Math.min(w*.0115,22))+'px "Avenir Next", system-ui'
  g.textAlign=align
  g.textBaseline='middle'
  g.fillStyle=ink
  g.fillText(str,x,y)
}
function wave(){
  const samples = data.waves[index]
  const peak = Math.max(...samples.map(Math.abs))
  const mid = h*.5, amp = h*.31
  const radius = Math.min(h*.18,w*.082)
  const count = Math.round(w/(w<700?2:2.9))
  const tau = 2*Math.PI
  if(index===0){
    for(let i=1;i<count;i++){
      const t=i/count, env=Math.sin(t*Math.PI)
      const y=mid-amp*samples[Math.round(t*4095)]/peak
      const r=radius*Math.sqrt(env)
      const angle=t*tau*4.5
      const x=w*t
      g.beginPath()
      g.ellipse(x,y,r*(.56+.25*Math.sin(angle)),r*1.07,.55*Math.cos(angle),0,tau)
      g.fillStyle=palette[Math.floor(t*palette.length*4.5)%palette.length]
      g.fill()
      stroke(ink,Math.max(.85,w*.00095))
    }
  }else{
    for(let j=0;j<42;j++){
      const v=j/41
      g.beginPath()
      for(let k=0;k<4096;k++){
        const t=k/4095, env=Math.sin(t*Math.PI)
        g.lineTo(t*w+(v-.5)*radius*.8*env,mid-amp*samples[k]/peak+(v-.5)*radius*1.75*env)
      }
      stroke(palette[Math.floor(v*8)],Math.max(2,radius*.06))
      stroke(ink,.5)
    }
  }
}
function terrain(ctx,offset=0){
  const {bands,slices} = data
  const isPhrase = chapter===2
  const live=chapter===5&&!reduced.matches
  const total = live?361:isPhrase?181:slices
  const start = isPhrase?(index-4)*181:181*4+34*data.repeats+offset
  const cols = live?total:Math.min(Math.ceil(w*.75),total)
  const levels = new Float32Array(cols*bands)
  for(let i=Math.max(0,-offset);i<Math.min(total,slices-offset);i++){
    const x=Math.floor(i*cols/total)
    for(let j=0;j<bands;j++){
      const y=maps[(start+i)*bands+j]
      const pos=x*bands+j
      levels[pos]=Math.max(levels[pos],y)
    }
  }
  const shades=['#ffd589','#ffad48','#ff7b22','#ff551e','#f93432','#f02353','#ef4e7b','#ff97ab','#b72962','#7b2050',ink]
  const dx=w*(live?2:1)/(cols-1)
  for(let j=bands-1;j>=0;j--){
    const v=j/(bands-1), base=h*(.95-.67*v)
    const y=x=>base-h*.34*clamp((levels[x*bands+j]-68)/138)**1.8
    ctx.beginPath()
    ctx.moveTo(0,base)
    for(let x=0;x<cols-1;x++){
      ctx.quadraticCurveTo(x*dx,y(x),(x+.5)*dx,(y(x)+y(x+1))*.5)
    }
    ctx.lineTo(dx*(cols-1),y(cols-1))
    ctx.lineTo(dx*(cols-1),h+1);ctx.lineTo(0,h+1)
    ctx.fillStyle=shades[Math.round((1-v)*(shades.length-1))]
    ctx.fill()
    ctx.strokeStyle=j<5?paper:ink
    ctx.lineWidth=Math.max(.85,w*.00085)
    ctx.stroke()
  }
}
function landmarks(){
  for(const [time,name] of [[data.phrase,'Phrase'],[data.loop,'Loop'],[452,'Fade']]){
    const x=Math.max(46,Math.min(w-46,time*w/data.seconds))
    label(name+' '+clock(time),x,h*.08)
    g.beginPath();g.moveTo(time*w/data.seconds,h*.08+14);g.lineTo(time*w/data.seconds,h*.35);stroke(ink,1.4)
  }
}
function loops(){
  const {repeats,bands} = data
  const dx=w*.9/34, dy=h*.82/repeats
  const colors=['#ffac34','#ff721c','#ff4e20','#f22f4f','#f32868','#d6285f','#ba2858','#94244e','#772043','#571636','#48142e',ink]
  for(let i=0;i<repeats;i++){
    const y=h*.17+dy*i
    const points=[]
    for(let x=0;x<34;x++){
      const pos=(181*4+i*34+x)*bands
      let sum=0
      for(let b=0;b<38;b++)sum+=maps[pos+b]
      points.push(y-dy*2.1*clamp((sum/38-130)/31))
    }
    g.beginPath()
    g.moveTo(0,y)
    for(let x=0;x<34;x++){
      const px=.05*w+dx*x
      g.quadraticCurveTo(px,points[x],px+dx*.5,(points[x]+(points[x+1]??y))*.5)
    }
    g.lineTo(w,y);g.lineTo(w,h);g.lineTo(0,h)
    g.fillStyle=colors[i];g.fill()
    stroke(i<6?ink:paper,Math.max(1,w*.0012))
  }
}
function landscape(t){
  const center=t*48000/2048
  const offset=Math.floor(center/180)*180-60
  if(tile!==offset){
    tile=offset
    art=document.createElement('canvas')
    art.width=2*canvas.width;art.height=canvas.height
    const ctx=art.getContext('2d')
    ctx.setTransform(scale,0,0,scale,0,0)
    terrain(ctx,offset)
  }
  g.clearRect(0,0,w,h)
  g.drawImage(art,-(center-60-offset)*w/180,0,2*w,h)
}
function paint(){
  const rect=canvas.getBoundingClientRect()
  w=rect.width;h=rect.height;scale=Math.min(devicePixelRatio,2)
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
  g.setTransform(scale,0,0,scale,0,0)
  tile=null
  if(chapter===5&&!reduced.matches)return update()
  if(chapter<2)wave()
  else if(chapter===3)loops()
  else terrain(g)
  if(chapter===4)landmarks()
  if(chapter===2||chapter===4||chapter===5)return update()
  art=document.createElement('canvas')
  art.width=canvas.width;art.height=canvas.height
  art.getContext('2d').drawImage(canvas,0,0)
  update()
}
function update(){
  const t=Math.max(0,audio.currentTime-data.starts[index])
  const progress=clamp(t/(data.starts[index+1]-data.starts[index]))
  if(chapter<5){
    const a=first[chapter], b=first[chapter+1]
    buttons[chapter].nextElementSibling.style.setProperty('--done',(index-a+progress)/(b-a)*100+'%')
  }
  marker.hidden=chapter<2||chapter===3
  marker.style.left='clamp(7px, '+100*progress+'%, 100% - 7px)'
  if(chapter===5){
    if(!reduced.matches){
      landscape(t)
      marker.style.left='33.333%'
    }
    slider.value=t
    slider.style.setProperty('--fill',progress*100+'%')
    $('#now').textContent=clock(t)
    slider.setAttribute('aria-valuetext',clock(t))
  }
  if(chapter>=2&&chapter!==3)return
  g.clearRect(0,0,w,h)
  g.drawImage(art,0,0,w,h)
  if(chapter===3){
    const cycle=Math.min(data.repeats-1,Math.floor(t/data.period))
    const dy=h*.82/data.repeats, y=h*.17+cycle*dy
    const x=w*(.05+.9*(t/data.period%1))
    g.fillStyle=cycle<6?ink:paper
    g.beginPath()
    g.arc(w*.025,y-dy*.1,Math.min(w*.013,dy*.35),0,2*Math.PI)
    g.fill()
    if(!reduced.matches){
      g.beginPath()
      g.moveTo(x,y-2*dy);g.lineTo(x,y+dy*.5)
      stroke(ink,6);stroke(paper,3)
    }
  }else if(!audio.paused&&!reduced.matches){
    const x=(t%.72)/.72*w*1.5-w*.24
    const glow=g.createLinearGradient(x-w*.22,0,x+w*.22,0)
    glow.addColorStop(0,'#fffacc00')
    glow.addColorStop(.5,'#fffaccaa')
    glow.addColorStop(1,'#fffacc00')
    g.globalCompositeOperation='source-atop'
    g.fillStyle=glow;g.fillRect(0,0,w,h)
    g.globalCompositeOperation='source-over'
  }
  if(chapter<2){
    label(index===0?data.pitch.toFixed(2)+' Hz':fmt([1,2,8,2048][index])+' pitches',w*.05,h*.9,'left')
    label('85.33 ms',w*.95,h*.9,'right')
  }
}
function show(i){
  index=i
  chapter=first.findLastIndex(k=>i>=k)
  ears.forEach((button,c)=>{
    button.hidden=chapter<2
    if(button.hidden&&button.getAttribute('aria-pressed')==='true')muteSide(c,false)
  })
  $('section h2').textContent=steps[i][0]
  $('#copy').textContent=steps[i][1]
  buttons.forEach((button,j)=>{
    button.setAttribute('aria-current',j===chapter)
    button.nextElementSibling?.style.setProperty('--done',j<chapter?'100%':'0%')
  })
  marker.classList.toggle('scan',chapter===4)
  $('#seek').hidden=chapter!==5
  $('#skip span').textContent=chapter===5?'To loop':'Full song'
  $('#skip').setAttribute('aria-label',chapter===5?'Seek to loop in full song':'Skip to full song')
  canvas.setAttribute('aria-label',[
    'A '+data.pitch.toFixed(2)+' Hz sine wave fading in and out over 85.33 ms',
    'The combined waveform of the selected pitches',
    'Pitch bands across the phrase, from bass in front to treble in back',
    'Twelve rows of three beats each. Taller peaks mark stronger beeps.',
    'Pitch bands across the song, from bass in front to treble in back',
    'A rolling view of the pitch bands around the playhead.'
  ][chapter])
  paint()
}
function jump(i){
  audio.currentTime=data.starts[i]
  show(i)
}
function tick(now){
  if(!reduced.matches||now-last>=200){
    const i=Math.min(steps.length-1,data.starts.findLastIndex(start=>audio.currentTime+.00001>=start))
    if(i!==index)show(i)
    else update()
    last=now
  }
  if(!audio.paused)frame=requestAnimationFrame(tick)
}
function state(){
  const paused=audio.paused
  const text=paused?'Play':'Pause'
  $('#play').setAttribute('aria-label',text)
  $('#play span').textContent=text
  $('#play path').setAttribute('d',paused?'M6 4v16l14-8z':'M5 4h4v16H5zM15 4h4v16h-4z')
  cancelAnimationFrame(frame)
  if(!paused)frame=requestAnimationFrame(tick)
  else update()
}
function toggle(){
  if(!audio.paused)return audio.pause()
  if(audio.currentTime>=data.starts.at(-1)-.01)jump(10)
  audio.play().catch(error=>{if(error.name!=='AbortError')failed()})
}
function failed(){
  $('#copy').textContent='Audio could not load. Reload the page to try again.'
}
$('#about').onclick=()=>$('dialog').showModal()
function muteIcon(button,muted,side=''){
  button.setAttribute('aria-label',(muted?'Unmute':'Mute')+side)
  button.setAttribute('aria-pressed',muted)
  button.querySelector('path:last-child').setAttribute('d',muted?'M16 9l6 6m0-6-6 6':'M16 8q4 4 0 8m3-11q7 7 0 14')
}
$('#mute').onclick=()=>{
  audio.muted=!audio.muted
  muteIcon($('#mute'),audio.muted)
}
const ears=document.querySelectorAll('.ear')
function muteSide(c,muted){
  audio.muteSide(c,muted)
  muteIcon(ears[c],muted,c?' right':' left')
}
ears.forEach((button,c)=>{
  button.onclick=()=>muteSide(c,button.getAttribute('aria-pressed')==='false')
})
function player(info){
  const worker=new Worker(new URL('./let-it-happen-worker.js',import.meta.url),{type:'module'})
  const sources=new Set()
  const sides=[false,false]
  let context, split, channels, gain, id=0, position=0, start, until, pending=false, done=false
  const audio={
    paused:true,
    get currentTime(){
      return start===undefined?position:position+Math.max(0,Math.min(context.currentTime,until)-start)
    },
    set currentTime(t){
      position=t
      id++
      for(const source of sources)source.stop()
      sources.clear()
      start=until=undefined
      pending=done=false
      if(!audio.paused)pull()
    },
    get muted(){return muted},
    set muted(value){
      muted=value
      if(gain)gain.gain.value=muted?0:1
    },
    muteSide(c,value){
      sides[c]=value
      if(!context)return
      const param=channels[c].gain, t=context.currentTime, level=param.value
      param.cancelScheduledValues(t)
      if(audio.paused)param.setValueAtTime(value?0:1,t)
      else{
        param.setValueAtTime(level,t)
        param.linearRampToValueAtTime(value?0:1,t+.012)
      }
    },
    async play(){
      if(!context){
        context=new AudioContext({sampleRate:48000})
        split=context.createChannelSplitter(2)
        const merge=context.createChannelMerger(2)
        channels=sides.map((off,c)=>{
          const channel=context.createGain()
          channel.gain.value=off?0:1
          split.connect(channel,c)
          channel.connect(merge,0,c)
          return channel
        })
        gain=context.createGain()
        merge.connect(gain)
        gain.connect(context.destination)
        gain.gain.value=muted?0:1
      }
      audio.paused=false
      state()
      pull()
      await context.resume()
    },
    pause(){
      audio.paused=true
      context.suspend()
      state()
    }
  }
  let muted=false
  function pull(){
    if(pending||audio.paused)return
    if(done){
      if(!sources.size)audio.pause()
      return
    }
    if(until-context.currentTime>2)return
    pending=true
    if(start===undefined){
      const step=Math.min(10,info.starts.findLastIndex(t=>t<=position))
      worker.postMessage({id,step,skip:Math.round((position-info.starts[step])*48000)})
    }else worker.postMessage({id})
  }
  function fail(){
    const t=audio.currentTime
    if(!audio.paused)audio.pause()
    // Drop the queued audio and the failed stream, so Play starts a new one.
    audio.currentTime=t
    failed()
  }
  worker.onerror=fail
  worker.onmessage=({data:message})=>{
    if(message.error)return fail()
    if(message.waves){
      info.waves=message.waves.map(row=>Array.from(row))
      ready(info)
      return
    }
    if(message.id!==id)return
    pending=false
    done=message.done
    if(!done){
      const {pair}=message
      const buffer=context.createBuffer(2,pair[0].length,48000)
      for(let c=0;c<2;c++){
        const channel=buffer.getChannelData(c)
        for(let i=0;i<channel.length;i++)channel[i]=pair[c][i]/32768
      }
      const source=context.createBufferSource()
      source.buffer=buffer
      source.connect(split)
      sources.add(source)
      source.onended=()=>{if(sources.delete(source))pull()}
      const now=context.currentTime
      if(until===undefined||until<now){
        position=audio.currentTime
        start=until=(Math.round(now*48000)+720)/48000
      }
      source.start(until)
      until=(Math.round(until*48000)+buffer.length)/48000
    }
    pull()
  }
  worker.postMessage({info})
  return audio
}
async function setup(){
  const [info,bands]=await Promise.all([fetch(base+'data.json'),fetch(base+'bands.bin')])
  if(!info.ok||!bands.ok)throw Error('Missing data')
  maps=new Uint8Array(await bands.arrayBuffer())
  audio=player(await info.json())
}
function ready(info){
  data=info
  steps[3][1]='All 2,048 pitches in the left ear, at '+clock(data.moment)+' in the song.'
  steps[10][1]=fmt(data.beeps)+' beeps. Every decoded sample matches.'
  $('#proof').textContent=fmt(data.slices)+' slices, '+fmt(data.beeps)+' beeps. We compared all '+fmt(data.samples)+' samples of the stereo rebuild with the decoded recording at 48 kHz and 16 bits. '+data.mismatches+' mismatches. Maximum error of '+data.maximum+' sample units.'
  slider.max=data.seconds
  $('#end').textContent=clock(data.seconds)
  slider.oninput=()=>{
    audio.currentTime=data.starts[10]+Number(slider.value)
    update()
  }
  $('#skip').onclick=()=>{
    if(chapter!==5)return jump(10)
    audio.currentTime=data.starts[10]+data.loop
    update()
  }
  $('#back').onclick=()=>jump((index+steps.length-1)%steps.length)
  $('#forward').onclick=()=>jump((index+1)%steps.length)
  $('#play').onclick=toggle
  document.addEventListener('keydown',e=>{
    if($('dialog').open||e.metaKey||e.ctrlKey||e.altKey)return
    if(e.code==='Space'&&!e.target.matches('button:focus-visible')){
      e.preventDefault()
      if(!e.repeat)toggle()
    }
    if(e.target===slider){
      if(['ArrowRight','ArrowLeft'].includes(e.key)){
        e.preventDefault()
        slider.value=Number(slider.value)+(e.key==='ArrowLeft'?-5:5)
        slider.oninput()
      }
      return
    }
    if(e.key==='ArrowRight')$('#forward').click()
    if(e.key==='ArrowLeft')$('#back').click()
  })
  show(0)
  reduced.addEventListener('change',paint)
  new ResizeObserver(paint).observe(canvas)
  $('nav').inert=$('#player').inert=false
}
setup().catch(failed)
