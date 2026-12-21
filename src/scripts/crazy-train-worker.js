const n=2048, hop=9600
const bank=new Float32Array(n*2*n)
const windowShape=Float64Array.from({length:2*n},(_,i)=>Math.sin(Math.PI*(i+.5)/(2*n)))
const cache=new Map()
let info, stream, controller

function beep(k,i){
  return Math.cos(Math.PI/n*(i+.5+n/2)*(k+.5))*windowShape[i]
}
// Two pairs: passage() keeps the previous slice as its tail.
const sums=[0,1].map(()=>[new Float64Array(2*n),new Float64Array(2*n)])
let flip=0
function sum(rows,offset){
  const length=2*n
  const [left,right]=sums[flip^=1]
  left.fill(0);right.fill(0)
  for(let k=0;k<n;k+=4){
    const p=offset+k
    const a=rows[p], b=rows[p+1], c=rows[p+2], d=rows[p+3]
    const e=rows[p+n], f=rows[p+n+1], g=rows[p+n+2], h=rows[p+n+3]
    for(let i=0,j=k*length;i<length;i++,j++){
      const x=bank[j], y=bank[j+length], z=bank[j+2*length], w=bank[j+3*length]
      left[i]=left[i]+a*x+b*y+c*z+d*w
      right[i]=right[i]+e*x+f*y+g*z+h*w
    }
  }
  return [left,right]
}
function pcm(x){
  const r=Math.round(x)
  return Math.max(-32768,Math.min(32767,r-x===.5?r-(r&1):r))
}

function add(wave,k,level,at=0){
  for(let i=0;i<2*n;i++)wave[at+i]+=level*beep(k,i)
}
function init(){
  const {keys,amps}=info
  const clips={}
  for(let k=0;k<n;k++)
    for(let i=0;i<2*n;i++)bank[k*2*n+i]=beep(k,i)
  for(let ch=0;ch<2;ch++){
    const total=new Float64Array(2*n)
    keys[ch].forEach((k,j)=>{
      const tone=new Float64Array(2*n)
      add(tone,k,amps[ch][j])
      for(let i=0;i<total.length;i++)total[i]+=tone[i]
      ;(clips['tone'+j]??=[]).push(Int16Array.from(tone,pcm))
      ;(clips['sum'+j]??=[]).push(Int16Array.from(total,pcm))
    })
  }
  const level=amps[0][0], [first,second]=keys[0]
  for(let j=0;j<6;j++){
    const wave=new Float64Array(j===5?3*n:2*n)
    add(wave,j?second:first,j<2?level:j===3?-level/2:level/2)
    if(j>=4)add(wave,second,-level/2,j===5?n:0)
    const row=Int16Array.from(wave,pcm)
    clips['wave'+j]=[row,row]
  }
  postMessage({clips})
}
async function levels(key,signal){
  if(cache.has(key))return cache.get(key)
  const response=await fetch('/crazy-train/generated/levels/'+key+'.bin',{signal})
  if(!response.ok)throw Error('Missing levels '+key)
  const bytes=await response.arrayBuffer()
  const rows=key==='riff'?new Float64Array(bytes):new Float32Array(bytes)
  if(cache.size===4)cache.delete(cache.keys().next().value)
  cache.set(key,rows)
  return rows
}
async function* passage(start,end,count,signal,scan,fadeStart){
  const first=Math.floor(start/n)
  let tail,block,size=0
  for(let j=first;j<=Math.ceil(end/n);j++){
    const key=count<n?'riff':scan===undefined?Math.floor(j/info.chunk):'scan'+scan
    const rows=await levels(key,signal)
    signal?.throwIfAborted()
    const offset=(scan===undefined?j%info.chunk:j-first)*2*n
    const waves=count===n?sum(rows,offset):[0,1].map(ch=>{
      const frame=j-Math.round(info.start*info.rate/n)
      const wave=new Float64Array(2*n)
      for(let i=0;i<count;i++)add(wave,info.strongest[frame][ch][i],rows[(frame*2+ch)*32+i])
      return wave
    })
    if(tail){
      const base=(j-1)*n,lo=Math.max(0,start-base),hi=Math.min(n,end-base)
      if(!size){
        const limit=scan===undefined?(j===first+1?4:8)*n-lo:end-start
        block=[0,1].map(()=>new Int16Array(Math.min(limit,end-base-lo)))
      }
      for(let ch=0;ch<2;ch++)
        for(let i=lo;i<hi;i++)block[ch][size+i-lo]=pcm(tail[ch][n+i]+waves[ch][i])
      size+=hi-lo
      if(size===block[0].length){
        if(fadeStart!==undefined){
          for(let i=0;i<size;i++){
            const pos=base+hi-size+i
            const gain=Math.min(pos-fadeStart,end-1-pos,479)/479
            for(const row of block)row[i]=pcm(row[i]*gain)
          }
        }
        yield block
        size=0
      }
    }
    tail=waves
  }
}
// Preserve NumPy's sin² weights where rational values can cause half-integer ties.
const tieWeights=new Map([[3200,.25],[4800,.4999999999999999],[6400,.7500000000000001],
                          [12800,.7499999999999999],[14400,.5000000000000001],[16000,.25000000000000033]])
const fade=Float64Array.from({length:2*hop},(_,i)=>tieWeights.get(i)??Math.sin(Math.PI*i/(2*hop))**2)
async function* sweep(skip,signal){
  let prev=[0,1].map(()=>new Float64Array(hop))
  for(let i=Math.max(0,Math.floor(skip/hop)-1);i<info.scan.length;i++){
    const start=info.scan[i]
    for await(const pair of passage(start,start+2*hop,n,signal,i)){
      const next=[0,1].map(()=>new Float64Array(hop))
      for(let j=0;j<hop;j++){
        for(let c=0;c<2;c++){
          prev[c][j]+=pair[c][j]*fade[j]
          next[c][j]=pair[c][hop+j]*fade[hop+j]
        }
      }
      if(skip<(i+1)*hop)yield prev.map(x=>Int16Array.from(x.subarray(Math.max(0,skip-i*hop)),pcm))
      prev=next
    }
  }
  yield prev.map(x=>Int16Array.from(x.subarray(Math.max(0,skip-info.scan.length*hop)),pcm))
}

onmessage=async({data:{id,config,name,skip}})=>{
  try{
    if(config){
      info=config
      return init()
    }
    if(name){
      controller?.abort()
      controller=new AbortController()
      const {signal}=controller
      const start=Math.round(info.start*info.rate)
      stream=name==='scan'?sweep(skip,signal):name==='full'
        ?passage(skip,info.samples/2,n,signal)
        :passage(start+skip,start+(info.length-1)*n,+name.slice(4),signal,undefined,start)
    }
    const {value:pair,done}=await stream.next()
    postMessage({id,pair,done},pair?.map(x=>x.buffer)??[])
  }catch(error){
    if(error.name!=='AbortError')postMessage({id,error:error.message})
  }
}
