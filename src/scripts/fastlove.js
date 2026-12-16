const $ = selector => document.querySelector(selector)
const fmt = x => x.toLocaleString('en-US')
const clock = seconds => Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')
const stamp = t => clock(t)+'.'+String(Math.floor(t*1000)%1000).padStart(3,'0')
const clamp = x => Math.min(1,Math.max(0,x))
const canvas = $('canvas'), g = canvas.getContext('2d')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const base = '/fastlove/generated/'
function failed(error){
  $('#caption').textContent='Audio could not load. Reload the page to try again.'
  console.error(error)
}
const data = await fetch(base+'data.json').then(r=>{
  if(!r.ok)throw Error('data.json '+r.status)
  return r.json()
}).catch(error=>{
  failed(error)
  throw error
})
const audio = new AudioContext({sampleRate:data.rate})
const gain = audio.createGain()
gain.connect(audio.destination)
const buffers = new Map()
const {n,rate,tones,counts,channels,frames,length,bins,columns} = data
const pitch = k => (k+.5)*rate/(2*n)
const hz = k => pitch(k).toFixed(1)
const db = a => (20*Math.log10(Math.abs(a)/32768)).toFixed(1)
const ms = samples => (1000*samples/rate).toFixed(2)
const unit = (x,u) => x+' <em>'+u+'</em>'
const steps = [], chapters = []
function chapter(label){
  const button = document.createElement('button')
  const first = steps.length
  button.textContent = label
  button.onclick = ()=>jump(first)
  $('nav').append(button)
  chapters.push({button,first})
}
function step(name,title,copy,metrics,duration,repeat){
  steps.push({name,title,copy,metrics,duration,repeat,chapter:chapters.length-1})
}

$('#duration').textContent = clock(data.seconds)
$('#source').onclick = ()=>$('dialog').showModal()
$('#detail').textContent = data.file+' supplied the pitches and signed levels. Each sound you hear comes from adding scaled copies of the same windowed beep.'
$('#format').textContent = 'Every '+ms(n)+' ms, '+fmt(n)+' pitches overlap the previous slice in each channel. Each beep lasts '+ms(2*n)+' ms. The disc maps time around the rim and pitch from the centre out.'
$('#comparison').textContent = fmt(data.tonesSummed)+' beeps summed, including '+fmt(data.tonesSummed-data.nonzero)+' at zero level. Compared with '+fmt(data.samples)+' decoded '+data.bits+'-bit samples at '+fmt(rate)+' Hz, the largest difference was '+data.maximum+' LSB.'

chapter('Beep')
const intro = [
  ['One beep','One pitch from Fastlove fades in and out.'],
  ['Raise the pitch','More cycles in the same time make a higher note.'],
  ['Turn it down','Halve the height of the wave. The pitch stays put.'],
  ['Flip the wave','Each peak becomes a trough. The note sounds the same.'],
  ['Silence','Add the original back. The two waves cancel exactly.'],
  ['Delay the copy','Shift the flipped wave by half a window. The sound returns.']
]
intro.forEach(([title,copy],i)=>step('beep'+i,title,copy,{
  Pitch:unit(hz(data.keys[+!!i]),'Hz'),
  [i>3?'Each level':'Level']:unit(db(data.level/(i<2?1:2)),'dBFS'),
  ...(i<3?{Duration:unit(ms(2*n),'ms')}:i===3?{Polarity:'Inverted'}:{Delay:unit(ms(i===5?n:0),'ms')})
},2.1,.7))

chapter('Slice')
tones.forEach(([k,a],i)=>step('sum'+i,i===tones.length-1?'One slice':'Add a beep',
  'Hear the new tone alone, then hear it in the sum.',{
    'Left channel':stamp(data.slice),'Tones added':(i+1)+' / '+tones.length,
    'New pitch':unit(hz(k),'Hz')
  },i===tones.length-1?2.4:1.8,.6))

chapter('Phrase')
counts.forEach((k,i)=>step(String(k),fmt(k)+(k===1?' pitch':' pitches')+' per slice',
  ['Follow the strongest pitch in each channel of the hook.',
   'Hear the bass and vocal begin to separate.',
   'The softer harmonies and drum hits come through.',
   'All the pitches overlap to bring back the full hook.'][i],
  {'Hook starts':clock(data.start),'Slice spacing':unit(ms(n),'ms'),'Beeps summed':fmt(k*length*channels)}))

chapter('Track')
step('scan','The whole track','Short crossfades sweep through the reconstructed song.',
  {'Song time':'','Slices drawn':'','Beeps drawn':''})
chapter('Rebuild')
step('full',data.errors?'Rebuild complete':'Every sample matches',
  fmt(data.samples)+' decoded samples checked against the sum of the beeps.',
  {'Beeps summed':fmt(data.tonesSummed),'Mismatches':fmt(data.errors),'Max error':unit(data.maximum,'LSB')})

let index=0, playing=false, offset=0, origin=0, nodes=[], raf, ready=false
let phrase, track, live, w, h, ratio, layer, stats
const style=getComputedStyle(document.documentElement)
const [ground,ink,blue,cyan,pink,rim]=['ground','ink','blue','cyan','pink','rim'].map(key=>style.getPropertyValue('--'+key).trim())
const line='#97baff48', grid='#97baff21', divider='#97baff80'
const colours=[blue,pink,cyan,'#c29aff','#ff9287','#60c4ff']
function text(str,x,y,align='left',size=14,color=ink,weight=500){
  g.fillStyle=color
  g.font=weight+' '+size+'px "Helvetica Neue",Arial,sans-serif'
  g.textAlign=align
  g.textBaseline='middle'
  g.fillText(str,x,y)
}
function rule(x,y,x2,y2,stroke=line,thickness=1){
  g.beginPath()
  g.moveTo(x,y);g.lineTo(x2,y2)
  g.lineWidth=thickness;g.strokeStyle=stroke;g.stroke()
}
function dot(x,y,r,fill){
  g.beginPath();g.arc(x,y,r,0,Math.PI*2)
  g.fillStyle=fill;g.fill()
}
function trace(samples,x,y,width,scale,color,thickness=2){
  g.beginPath()
  const stride=Math.max(1,Math.floor(samples.length/(width*2)))
  for(let i=0;i<samples.length;i+=stride)
    g.lineTo(x+width*i/(samples.length-1),y-samples[i]*scale)
  g.lineWidth=thickness;g.strokeStyle=color;g.stroke()
}
function ribbon(samples,x,y,width,height,peak){
  const parts=Math.ceil(width*1.6)
  const spread=Math.min(width*.043,height*.18)
  const layers=Math.ceil(spread*2)+20
  const palette=['#2944bb','#456aff','#599dff','#84faff','#f4ffff','#bfcaff','#9761ff','#5827c0','#345df1','#1f3eb8']
  const wash=g.createLinearGradient(x,0,x+width,0)
  ;['#466aff','#447aff',cyan,'#305aff','#5944ee',pink,'#734aff','#435dff'].forEach((c,i)=>wash.addColorStop(i/7,c))
  for(let j=layers;j>=0;j--){
    const z=j/layers
    const gradient=g.createLinearGradient(0,y-height*.5,0,y+height*.5)
    for(let i=0;i<palette.length;i++)
      gradient.addColorStop(i/(palette.length-1),palette[(i+Math.floor(z*4))%palette.length])
    g.beginPath()
    for(let i=0;i<=parts;i++){
      const u=i/parts, env=Math.sin(u*Math.PI)
      const sample=samples[Math.round(u*(samples.length-1))]/peak
      g.lineTo(x+width*u+spread*z*env,y-height*(sample*(.45-.095*z)+.15*z*env))
    }
    g.strokeStyle=j===0?rim:j%8===0?'#d8f5ff99':j%3===0?wash:gradient
    g.lineWidth=j===0?2.5:1.25
    g.globalAlpha=j===0?1:.72
    g.stroke()
  }
  g.globalAlpha=1
}
const channel = name => buffers.get(name).getChannelData(0)
function beep(){
  const samples=channel(steps[index].name), middle=h*.48
  const height=Math.min(h*.83,w*.67), scale=height*.45*32768/data.level
  const ticks=w<550?40:100
  for(let i=0;i<=ticks;i++){
    const x=w*i/ticks
    if(i%10===0)rule(x,h*.03,x,h*.92,grid)
    rule(x,h*.92,x,h*.92-(i%10?5:11),i%10?divider:blue)
  }
  rule(0,middle,w,middle,line)
  const duration=samples.length
  for(let i=0;i<=4;i++){
    if(w<550 && i%2)continue
    text(ms(duration*i/4)+' ms',i*w/4,Math.min(h-7,h*.92+17),i===0?'left':i===4?'right':'center',w<550?12:14)
  }
  if(index<3){
    g.setLineDash([3,5])
    for(const dir of [-1,1]){
      g.beginPath()
      for(let i=0;i<=w;i++)g.lineTo(i,middle+dir*height*.45*Math.sin(Math.PI*i/w))
      g.strokeStyle=divider;g.lineWidth=1;g.stroke()
    }
    g.setLineDash([])
  }
  if(index>=3){
    trace(channel('beep2'),0,middle,index===5?w*2/3:w,scale,colours[1],1.7)
    if(index>=4)trace(channel('beep3'),index===5?w/3:0,middle,index===5?w*2/3:w,scale,colours[2],1.7)
  }
  if(index===4)rule(0,middle,w,middle,blue,3)
  else ribbon(samples,0,middle,w,height,Math.abs(data.level)/32768)
  dot(4,middle,4,rim);dot(w-4,middle,4,rim)
}
function slice(){
  const mobile=w<600, left=mobile?92:Math.min(310,w*.28), width=w-left
  const height=h*.73/tones.length
  const active=index-chapters[1].first
  tones.forEach(([k,a],j)=>{
    const y=(j+.5)*height,c=colours[j]
    rule(left,y,w,y)
    if(j>active)return
    dot(10,y,8,c)
    rule(6,y,14,y,ground,1.6)
    if(a>0)rule(10,y-4,10,y+4,ground,1.6)
    text(hz(k)+' Hz',27,mobile?y-7:y,'left',mobile?12:Math.min(20,w*.021),c,600)
    text(db(a)+(mobile?' dB':' dBFS'),mobile?27:left-22,mobile?y+8:y,mobile?'left':'right',mobile?11:15)
    trace(channel('tone'+j),left,y,width,height*.40*32768/Math.abs(tones[0][1]),c,j===active?2.5:1.65)
  })
  rule(0,h*.753,w,h*.753,divider)
  text(mobile?'Sum':'Running sum',0,h*.875,'left',mobile?18:Math.min(27,w*.027),ink,700)
  const samples=channel(steps[index].name)
  ribbon(samples,left,h*.875,width,h*.22,Math.max(...samples.map(Math.abs)))
}

const spectrum=['#727cff','#5995ff','#42c2ff','#46e6dc','#8982ff','#c681ff','#ff64b8']
function band(v){return spectrum[Math.min(spectrum.length-1,Math.floor(v*spectrum.length))]}
const logPitch=k=>Math.log(1+k/3)/Math.log(1+n/3)
const gutter=()=>w<550?42:66
function stereo(k){
  const left=gutter(),dx=(w-left)/length,mid=h*.4
  const size=Math.min(4,Math.max(1.6,dx*.46))
  const rows=Math.ceil(h*.35*ratio)
  const pitches=Uint16Array.from({length:n},(_,i)=>Math.floor(logPitch(i)*rows))
  const peaks=new Uint8Array(rows)
  for(const ch of [0,1]){
    const dir=ch===0?-1:1
    text(ch?'Right':'Left',0,mid+dir*h*.19,'left',w<550?13:18,ink,600)
    for(let j=0;j<5;j++){
      const y=mid+dir*h*(.025+.087*j)
      rule(left,y,w,y,grid)
    }
    for(let i=0;i<length;i++){
      const x=left+(i+.5)*dx
      const start=(i*channels+ch)*n
      if(k===n){
        // Peak per screen row prevents dense high pitches from saturating the plot.
        peaks.fill(0)
        for(let j=0;j<n;j++){
          const row=pitches[j]
          peaks[row]=Math.max(peaks[row],phrase[start+j])
        }
        for(let row=0;row<rows;row++){
          const v=row/rows, y=mid+dir*h*(.025+.35*v)
          if(!peaks[row])continue
          g.fillStyle=band(v)
          g.globalAlpha=clamp((peaks[row]-85)/85)**1.08
          g.fillRect(x-dx*.43,y,Math.max(1,dx*.86),1.25/ratio)
        }
      }else{
        for(let j=k-1;j>=0;j--){
          const bin=data.strongest[i][ch][j], strength=phrase[start+bin]
          const v=logPitch(bin),y=mid+dir*h*(.025+.35*v),c=band(v)
          const r=size*(k===1?1.35:k===6?.87:.55)*clamp(strength/175)
          g.globalAlpha=.13
          dot(x,y,r*2.1,c)
          g.globalAlpha=clamp((strength-72)/95)
          dot(x,y,r,c)
          if(r>2)dot(x,y,r*.4,ink)
        }
      }
      g.globalAlpha=1
    }
  }
  rule(left,mid,w,mid,divider)
  text('Mix',0,h*.91,'left',w<550?13:18,ink,600)
  rule(left,h*.91,w,h*.91)
}
function head(x,bottom){
  g.globalCompositeOperation='source-atop'
  g.fillStyle='#060e2959';g.fillRect(x,0,w-x,bottom)
  g.globalCompositeOperation='source-over'
  rule(x,0,x,bottom,ground,4)
  rule(x,0,x,bottom,ink,1.6)
  g.fillStyle=ink;g.beginPath();g.moveTo(x-6,0);g.lineTo(x+6,0);g.lineTo(x,10);g.fill()
}
function playPhrase(t,p){
  const left=gutter(),x=left+(w-left)*p
  head(x,h*.8)
  const buf=buffers.get(steps[index].name)
  const count=Math.floor(buf.sampleRate*.034),pos=Math.min(buf.length-count,Math.floor(t*buf.sampleRate))
  const l=buf.getChannelData(0),r=buf.getChannelData(1),out=new Float32Array(count)
  for(let i=0;i<count;i++)out[i]=(l[pos+i]+r[pos+i])/2
  trace(out,left,h*.91,w-left,h*.09/Math.max(.05,...out.map(Math.abs)),blue,1.8)
}
function heatmap(){
  const map=document.createElement('canvas')
  map.width=columns;map.height=Math.ceil(h*ratio)
  const ctx=map.getContext('2d')
  const img=ctx.createImageData(columns,map.height)
  const colors=spectrum.map(hex=>hex.slice(1).match(/../g).map(b=>parseInt(b,16)))
  for(let y=0;y<map.height;y++){
    const v=1-y/map.height
    const j=bins.findIndex(k=>logPitch(k)>=v)
    const bin=j<0?bins.length-1:j
    const c=v*(colors.length-1),low=Math.min(colors.length-2,Math.floor(c)),high=low+1
    for(let x=0;x<columns;x++){
      const a=track[x*bins.length+bin]
      const strength=clamp((a-100)/70)
      const glow=clamp((a-167)/53)
      const o=(y*columns+x)*4
      for(let b=0;b<3;b++){
        const base=colors[low][b]*(high-c)+colors[high][b]*(c-low)
        img.data[o+b]=base+(255-base)*glow
      }
      img.data[o+3]=255*Math.pow(strength,1.4)
    }
  }
  ctx.putImageData(img,0,0)
  g.drawImage(map,0,h*.035,w,h*.86)
  const ticks=w<550?4:8
  for(let j=0;j<=ticks;j++){
    const x=w*j/ticks
    rule(x,h*.9,x,h*.9+6,ink)
    text(clock(data.seconds*j/ticks),x,Math.min(h-7,h*.9+19),j===0?'left':j===ticks?'right':'center',w<550?12:14)
  }
}
function playScan(p){
  const pos=Math.floor(frames*p)
  stats[0].textContent=clock(p*data.seconds)
  stats[1].textContent=fmt(pos)
  stats[2].textContent=fmt(pos*channels*n)
  head(w*p,h*.9)
}

function project(angle,radius){
  const narrow=w<h*1.55
  const x=Math.cos(angle)*radius,y=Math.sin(angle)*radius
  return [w*(.5+.46*x),h*(.46+(narrow?.33:.29)*y)-x*h*.10]
}
function disc(){
  // One revolution is the whole song. Lift strong frequency bands off the disc.
  const tau=Math.PI*2,rows=bins.length
  const colors=['#343cff','#1968ff','#108bff','#00c6df','#3645ff','#932bff','#f52299','#344aff']
  const exposure=Math.min(1,Math.sqrt(w*h/470000))
  g.globalCompositeOperation='screen'
  for(let j=0;j<rows;j++){
    const v=logPitch(bins[j]),r=.17+.83*v
    const c=colors[Math.floor(v*colors.length)]
    for(let i=0;i<columns;i+=3){
      const value=track[i*rows+j]
      if(value<91)continue
      const angle=i/columns*tau-Math.PI/2
      const [x,y]=project(angle,r)
      const level=clamp((value-98)/108)
      const lift=Math.pow(level,4)*h*.20*v**.4
      const glitter=(i*31+j*17)%53
      const shine=Math.cos(2*angle+v*.8)
      g.globalAlpha=exposure*(.065+.83*level)
      g.fillStyle=shine>.985?'#adf6ff':glitter<3?'#96caff':shine<-.8?'#304dcb':c
      const size=(w<550?.6:1)+level*(glitter<6?1.75:1)
      g.fillRect(x,y-lift,size,size)
      if(glitter<10)g.fillRect(x,y+lift*.55,size*.8,size*.8)
    }
  }
  g.globalAlpha=1
  g.globalCompositeOperation='source-over'
  for(const radius of [.16,.11,.17,1.015]){
    g.beginPath()
    for(let i=0;i<=500;i++)g.lineTo(...project(i*tau/500,radius))
    if(radius===.16){g.fillStyle='#253b71';g.fill()}
    if(radius===.11){g.fillStyle=ground;g.fill()}
    g.strokeStyle=divider;g.lineWidth=1;g.stroke()
  }
  text('Left',0,h*.87,'left',13,ink,600)
  text('Right',0,h*.965,'left',13,ink,600)
}
function playDisc(t,p){
  const angle=p*2*Math.PI-Math.PI/2
  const [x,y]=project(angle,1.015)
  if(!reduced.matches){
    const mid=project(angle,.58)
    const glow=g.createRadialGradient(...mid,0,...mid,h*.24)
    glow.addColorStop(0,'#49dbff80');glow.addColorStop(.45,'#527dff40');glow.addColorStop(1,'#527dff00')
    g.globalCompositeOperation='source-atop'
    g.fillStyle=glow;g.fillRect(0,0,w,h*.83)
    g.globalCompositeOperation='source-over'
  }
  rule(...project(angle,.16),x,y,ground,5)
  rule(...project(angle,.16),x,y,ink,2)
  dot(x,y,5,cyan)
  text('Beeps playing now',0,14,'left',w<550?14:18,ink,600)
  text(clock(t)+' / '+clock(data.seconds),w,14,'right',w<550?14:18)
  const frame=Math.min(frames-2,Math.floor(t*rate/n))
  const left=gutter()+3,width=w-left
  for(let ch=0;ch<channels;ch++){
    const base=h*(ch?.965:.87)
    rule(left,base,w,base)
    // Both overlapping slices contribute to the current sample.
    for(let f=frame;f<=frame+1;f++){
      const start=(f*channels+ch)*data.loud*2
      for(let j=0;j<data.loud;j++){
        const k=live[start+2*j],v=logPitch(k),c=band(v)
        const amp=clamp((live[start+2*j+1]-100)/108)
        const px=left+width*v,py=base-h*.065*amp
        rule(px,base,px,py,c,w<550?1.5:2)
        dot(px,py,w<550?1.6:2.5,c)
        if(!amp)continue
        const [a,b]=project(angle,.17+.83*v)
        const dy=h*.13*amp**4
        rule(a,b,a,b-dy,'#a4eaffba',1.5)
        dot(a,b-dy,2+amp*2,c)
        dot(a,b-dy,1+amp,ground)
      }
    }
  }
}
function draw(t){
  const s=steps[index], p=clamp(t/s.duration)
  if(!layer){
    g.clearRect(0,0,w,h)
    switch(s.chapter){
      case 0:beep();break
      case 1:slice();break
      case 2:stereo(counts[index-chapters[2].first]);break
      case 3:heatmap();break
      case 4:disc();break
    }
    layer=document.createElement('canvas')
    layer.width=canvas.width;layer.height=canvas.height
    layer.getContext('2d').drawImage(canvas,0,0)
  }
  g.clearRect(0,0,w,h)
  g.drawImage(layer,0,0,w,h)
  if(s.chapter===2)playPhrase(t,p)
  else if(s.chapter===3)playScan(p)
  else if(s.chapter===4)playDisc(t,p)
  else if(playing&&!reduced.matches){
    const pulse=1-clamp(t%s.repeat/.46)
    const y=s.chapter===0?h*.48:h*(t<s.repeat?(index-chapters[1].first+.5)*.73/tones.length:.875)
    g.globalAlpha=pulse
    if(s.chapter===0){
      g.globalCompositeOperation='source-atop'
      const x=w*(1-pulse), glow=g.createLinearGradient(x-w*.14,0,x+w*.14,0)
      glow.addColorStop(0,'#c1fdff00');glow.addColorStop(.5,'#c1fdffbb');glow.addColorStop(1,'#c1fdff00')
      g.fillStyle=glow;g.fillRect(x-w*.14,0,w*.28,h*.9)
      g.globalCompositeOperation='source-over'
    }else{
      dot(10,y,10+(1-pulse)*12,'#75baff55')
    }
    g.globalAlpha=1
  }
  chapters.forEach(({button,first},i)=>{
    const end=chapters[i+1]?.first??steps.length
    button.style.setProperty('--progress',clamp((index+p-first)/(end-first))*100+'%')
  })
}
function show(){
  const s=steps[index]
  $('#headline').textContent=s.title
  $('#caption').textContent=s.copy
  $('#stats').setAttribute('aria-live',s.chapter===3?'off':'polite')
  $('#stats').innerHTML=Object.entries(s.metrics).map(([key,value])=>'<div><dt>'+key+'</dt><dd>'+value+'</dd></div>').join('')
  stats=$('#stats').querySelectorAll('dd')
  chapters.forEach(({button},i)=>button.setAttribute('aria-current',i===s.chapter))
  canvas.classList.toggle('seek',s.chapter===4)
  canvas.setAttribute('aria-label',[
    'Windowed tone and its time scale',
    'Signed pitches in order of level above the running sum',
    'Left and right pitches mirrored from low to high, with their mixed waveform below',
    'Whole song from left to right, high pitches at the top',
    'Time around the disc and the strongest beeps sounding in each channel, from low to high'
  ][s.chapter])
  $('#play').setAttribute('aria-label',playing?'Pause':'Play')
  $('#play path').setAttribute('d',playing?'M5 4h5v16H5zm9 0h5v16h-5z':'M6 3v18l15-9z')
  draw(offset)
}
function stop(){
  cancelAnimationFrame(raf)
  nodes.forEach(node=>node.stop())
  nodes=[]
}
let lastDraw=0
function tick(now){
  const t=audio.currentTime-origin
  if(t>=steps[index].duration){
    if(index===steps.length-1){
      playing=false;stop();offset=steps[index].duration;show()
    }else jump(index+1)
    return
  }
  if(!reduced.matches||now-lastDraw>=250){draw(t);lastDraw=now}
  raf=requestAnimationFrame(tick)
}
function jump(i,resume=0){
  stop()
  if(index!==i)layer=null
  index=i;offset=resume
  show()
  if(!playing)return
  const s=steps[index]
  origin=audio.currentTime-offset
  for(let at=0;at<s.duration-.0001;at+=s.repeat||s.duration){
    const buffer=buffers.get(s.chapter===1&&at===0?'tone'+(index-chapters[1].first):s.name)
    if(at+buffer.duration<=offset)continue
    const node=audio.createBufferSource()
    node.buffer=buffer;node.connect(gain)
    node.start(Math.max(origin+at,audio.currentTime),Math.max(0,offset-at))
    nodes.push(node)
  }
  raf=requestAnimationFrame(tick)
}
function resize(){
  const rect=canvas.getBoundingClientRect()
  w=rect.width;h=rect.height;ratio=Math.min(2,devicePixelRatio)
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)
  g.setTransform(ratio,0,0,ratio,0,0)
  layer=null
  if(ready)draw(playing?audio.currentTime-origin:offset)
}
new ResizeObserver(resize).observe(canvas)
$('#play').onclick=()=>{
  audio.resume()
  playing=!playing
  if(offset>=steps[index].duration)offset=0
  jump(index,playing?offset:audio.currentTime-origin)
}
$('#prev').onclick=()=>jump(Math.max(0,index-1))
$('#next').onclick=()=>jump((index+1)%steps.length)
$('#mute').onclick=()=>{
  gain.gain.value=1-gain.gain.value
  $('#mute').setAttribute('aria-pressed',!gain.gain.value)
  $('#mute').setAttribute('aria-label',gain.gain.value?'Mute':'Unmute')
  $('#sound').setAttribute('d',gain.gain.value?'M15 8q4 4 0 8m3-11q7 7 0 14':'M15 9l6 6m0-6-6 6')
}
document.addEventListener('keydown',e=>{
  if($('dialog').open||!ready||e.altKey||e.metaKey||e.ctrlKey)return
  if(e.code==='Space'&&!e.target.matches('button:focus-visible')){
    e.preventDefault()
    if(!e.repeat)$('#play').click()
  }
  if(e.key==='ArrowRight')$('#next').click()
  if(e.key==='ArrowLeft')$('#prev').click()
})
canvas.onpointerdown=e=>{
  if(steps[index].chapter===4)canvas.setPointerCapture(e.pointerId)
}
canvas.onpointerup=e=>{
  if(canvas.hasPointerCapture(e.pointerId))jump(index,clamp(e.offsetX/w)*steps[index].duration)
}
async function bytes(path){
  const response=await fetch(base+path)
  if(!response.ok)throw Error(path+' '+response.status)
  return response.arrayBuffer()
}
async function loadSound(name){
  // The generator writes fixed 44-byte PCM WAV headers. Preserve exact s16 values
  // instead of letting a browser decoder normalise positive peaks by 32767.
  // The full rebuild comes in parts to stay under the host's file size limit.
  const files=name==='full'?Array.from({length:data.parts},(_,i)=>'full'+i):[name]
  const parts=await Promise.all(files.map(async file=>new Int16Array(await bytes(file+'.wav'),44)))
  const buffer=audio.createBuffer(channels,parts.reduce((sum,pcm)=>sum+pcm.length,0)/channels,rate)
  for(let ch=0;ch<channels;ch++){
    const out=buffer.getChannelData(ch)
    let at=0
    for(const pcm of parts)
      for(let i=0;i<pcm.length/channels;i++)out[at++]=pcm[i*channels+ch]/32768
  }
  buffers.set(name,buffer)
}
try{
  const names=[...steps.map(s=>s.name),...tones.map((_,i)=>'tone'+i)]
  await Promise.all([
    ...names.map(loadSound),
    bytes('phrase.bin').then(b=>phrase=new Uint8Array(b)),
    bytes('track.bin').then(b=>track=new Uint8Array(b)),
    bytes('live.bin').then(b=>live=new Uint16Array(b)),
    document.fonts.ready
  ])
  steps.forEach(s=>s.duration??=buffers.get(s.name).duration)
  resize();ready=true;show()
  $('footer').inert=false
  $('#play').disabled=false
  performance.mark('player-ready')
}catch(error){
  failed(error)
}
