const $ = s => document.querySelector(s)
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
// The journey is split into short WAV parts to stay under the host's file size limit.
// This plays them back to back with Web Audio and offers the media element API the
// rest of this script uses.
const context = new AudioContext({sampleRate:48000})
const gain = context.createGain()
gain.connect(context.destination)
const parts = new Map()
let position = 0, origin, end, sources = [], session = 0
function part(i){
  // Read the s16 PCM after the generator's fixed 44-byte header, so positive peaks
  // are divided by 32768 like every other sample.
  if(!parts.has(i))parts.set(i,fetch(base+'journey'+i+'.wav').then(response=>{
    if(!response.ok)throw Error('journey'+i+' '+response.status)
    return response.arrayBuffer()
  }).then(bytes=>{
    const pcm=new Int16Array(bytes,44), buffer=context.createBuffer(2,pcm.length/2,48000)
    for(let ch=0;ch<2;ch++){
      const out=buffer.getChannelData(ch)
      for(let k=0;k<out.length;k++)out[k]=pcm[2*k+ch]/32768
    }
    return buffer
  }))
  return parts.get(i)
}
function schedule(i,buffer,offset,run){
  // If a part arrives late, hold the clock until it starts.
  origin+=Math.max(0,context.currentTime-(origin+i*data.chunk+offset))
  const node=context.createBufferSource()
  node.buffer=buffer
  node.connect(gain)
  node.start(origin+i*data.chunk+offset,offset)
  sources.push(node)
  end=i*data.chunk+buffer.duration
  if(i===data.parts-1)node.onended=()=>{
    if(run!==session)return
    position=end
    audio.paused=audio.ended=true
    sources=[]
    audio.onpause()
  }
}
function halt(){
  session++
  sources.forEach(node=>node.stop())
  sources=[]
  origin=undefined
}
async function begin(){
  halt()
  const run=session
  let i=Math.min(data.parts-1,Math.floor(position/data.chunk)), offset=position-i*data.chunk
  try{
    let buffer=await part(i)
    if(run!==session)return
    origin=context.currentTime-position
    for(;;){
      schedule(i,buffer,offset,run)
      offset=0
      if(i===data.parts-1)return
      for(const k of parts.keys())if(k<i-1||k>i+1)parts.delete(k)
      const next=part(i+1)
      await new Promise(done=>setTimeout(done,(origin+i*data.chunk-context.currentTime)*1000))
      buffer=await next
      if(run!==session)return
      i++
    }
  }catch(error){
    if(run!==session)return
    console.error(error)
    audio.pause()
    audio.onerror()
  }
}
const audio = {
  paused:true,
  ended:false,
  get currentTime(){
    return this.paused||origin===undefined?position:Math.min(context.currentTime-origin,end)
  },
  set currentTime(t){
    position=t
    this.ended=false
    if(!this.paused)begin()
  },
  get muted(){return !gain.gain.value},
  set muted(value){gain.gain.value=value?0:1},
  play(){
    if(this.paused){
      this.paused=this.ended=false
      context.resume()
      begin()
      this.onplay()
    }
  },
  pause(){
    if(this.paused)return
    position=this.currentTime
    this.paused=true
    halt()
    this.onpause()
  }
}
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
  if(audio.ended||audio.currentTime>=data.starts.at(-1)-.01)jump(10)
  audio.play()
}
function failed(){
  $('#copy').textContent='Audio could not load. Reload the page to try again.'
}
$('#about').onclick=()=>$('dialog').showModal()
$('#mute').onclick=()=>{
  audio.muted=!audio.muted
  $('#mute').setAttribute('aria-label',audio.muted?'Unmute':'Mute')
  $('#mute').setAttribute('aria-pressed',audio.muted)
  $('#sound').setAttribute('d',audio.muted?'M16 9l6 6m0-6-6 6':'M16 8q4 4 0 8m3-11q7 7 0 14')
}
async function setup(){
  const [info,bands]=await Promise.all([fetch(base+'data.json'),fetch(base+'bands.bin')])
  if(!info.ok||!bands.ok)throw Error('Missing data')
  maps=new Uint8Array(await bands.arrayBuffer())
  data=await info.json()
  steps[3][1]='All 2,048 pitches in the left ear, at '+clock(data.moment)+' in the song.'
  steps[10][1]=fmt(data.beeps)+' beeps. Every decoded sample matches.'
  $('#proof').textContent=fmt(data.slices)+' slices, '+fmt(data.beeps)+' beeps. We compared all '+fmt(data.samples)+' samples of the stereo rebuild with the decoded recording at 48 kHz and 16 bits. '+data.mismatches+' mismatches. Maximum error of '+data.maximum+' sample units.'
  audio.onerror=failed
  audio.onplay=audio.onpause=state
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
