const n=2048, rate=48000, hop=rate/4
const bank=new Float32Array(n*2*n)
const windowShape=Float64Array.from({length:2*n},(_,i)=>Math.sin(Math.PI*(i+.5)/(2*n)))
const tones=[], cache=new Map()
let info, stream, generation, controller

function beep(k,i){
  return Math.cos(Math.PI/n*(i+.5+n/2)*(k+.5))*windowShape[i]
}
function partial({bins,values},offset,count){
  const wave=new Float64Array(2*n)
  for(let k=offset;k<offset+count;k++){
    const level=values[k], pitch=bins[k]
    for(let i=0;i<2*n;i++)wave[i]+=level*beep(pitch,i)
  }
  return wave
}
function sum(row){
  const wave=new Float64Array(2*n)
  // Read four pitches together so the accumulator stays in a register.
  const length=2*n
  for(let k=0;k<n;k+=4){
    const a=row[k], b=row[k+1], c=row[k+2], d=row[k+3]
    if(!a&&!b&&!c&&!d)continue
    for(let i=0,j=k*length;i<length;i++,j++){
      wave[i]=wave[i]+a*bank[j]+b*bank[j+length]+c*bank[j+2*length]+d*bank[j+3*length]
    }
  }
  return wave
}
function pcm(x){
  const r=Math.round(x)
  return Math.max(-32768,Math.min(32767,r-x===.5?r-(r&1):r))
}
async function levels(key,signal){
  if(cache.has(key))return cache.get(key)
  const response=await fetch('/let-it-happen/generated/levels/'+key+'.bin',{signal})
  if(!response.ok)throw Error('Missing levels')
  const bytes=await response.arrayBuffer()
  if(key==='tone')return new Float64Array(bytes)
  const rows=key==='phrase'
    ?{values:new Float64Array(bytes,0,bytes.byteLength/10),bins:new Uint16Array(bytes,bytes.byteLength*8/10)}
    :new Float32Array(bytes)
  if(cache.size===4)cache.delete(cache.keys().next().value)
  cache.set(key,rows)
  return rows
}
async function init(){
  const row=await levels('tone')
  const tone=new Float64Array(2*n)
  const bins=Uint16Array.from(row.keys()).sort((a,b)=>Math.abs(row[b])-Math.abs(row[a]))
  for(let p=0;p<n;p++){
    const k=bins[p]
    for(let i=0;i<2*n;i++){
      const sample=beep(k,i)
      bank[k*2*n+i]=sample
      tone[i]+=row[k]*sample
    }
    if([1,2,8,n].includes(p+1))tones.push(Int16Array.from(tone,pcm))
  }
  postMessage({waves:tones})
}

async function* passage(start,end,count,signal,scan){
  const first=Math.floor(start/n)
  let tail, block, size=0, hops=4
  for(let j=first;j<=Math.ceil(end/n);j++){
    const key=count<n?'phrase':scan===undefined?Math.floor(j/info.chunk):'scan'+scan
    const rows=await levels(key,signal)
    signal.throwIfAborted()
    const offset=2*n*(scan===undefined?j%info.chunk:j-first)
    const waves=[]
    for(let c=0;c<2;c++){
      const a=offset+c*n
      waves.push(count<n?partial(rows,((j-first)*2+c)*64,count):sum(rows.subarray(a,a+n)))
    }
    if(tail){
      const base=(j-1)*n
      const lo=Math.max(0,start-base), hi=Math.min(n,end-base)
      if(!size){
        const limit=scan===undefined?hops*n-lo:end-start
        const length=Math.min(limit,end-base-lo)
        block=[new Int16Array(length),new Int16Array(length)]
      }
      for(let c=0;c<2;c++){
        for(let i=lo;i<hi;i++)block[c][size+i-lo]=pcm(tail[c][n+i]+waves[c][i])
      }
      size+=hi-lo
      if(size===block[0].length){
        hops=j===first+4?2:Math.min(8,hops+1)
        yield block
        size=0
      }
    }
    tail=waves
  }
}
async function* sweep(signal){
  let prev=[new Float64Array(hop),new Float64Array(hop)]
  for(const [i,start] of info.scan.entries()){
    for await(const pair of passage(start,start+2*hop,n,signal,i)){
      const next=[new Float64Array(hop),new Float64Array(hop)]
      for(let j=0;j<hop;j++){
        const weight=Math.sin(Math.PI*j/(2*hop))**2
        for(let c=0;c<2;c++){
          prev[c][j]+=pair[c][j]*weight
          next[c][j]=pair[c][hop+j]*Math.sin(Math.PI*(hop+j)/(2*hop))**2
        }
      }
      yield prev.map(row=>Int16Array.from(row,pcm))
      prev=next
    }
  }
  yield prev.map(row=>Int16Array.from(row,pcm))
}
async function* journey(step,skip,signal){
  for(;step<11;step++,skip=0){
    if(step<4){
      for(let i=0;i<4;i++){
        const beat=new Int16Array(.72*rate)
        beat.set(tones[step])
        yield [beat,beat.slice()]
      }
    }else if(step===9){
      yield* sweep(signal)
    }else{
      const length=Math.round((info.starts[step+1]-info.starts[step])*rate)
      const origin=Math.round((step<8?info.phrase:step===8?info.loop:0)*rate)
      const count=[1,8,64][step-4]??n
      for await(const pair of passage(origin+skip,origin+length,count,signal)){
        if(step!==10){
          for(let i=0;i<pair[0].length;i++){
            const fade=Math.min(skip+i,length-1-skip-i,479)/479
            for(const row of pair)row[i]=pcm(row[i]*fade)
          }
        }
        skip+=pair[0].length
        yield pair
      }
    }
  }
}
onmessage=async({data})=>{
  try{
    if(data.info){
      info=data.info
      return await init()
    }
    if(data.step!==undefined){
      controller?.abort()
      generation=data.id
      controller=new AbortController()
      stream=journey(data.step,data.skip,controller.signal)
    }
    const {value:pair,done}=await stream.next()
    if(data.id===generation)postMessage({id:generation,pair,done},pair?.map(row=>row.buffer)??[])
  }catch(error){
    if(error.name!=='AbortError')postMessage({error:true})
  }
}
