const n=2048, half=n/2, hop=9600
const bank=new Float32Array(n*n)
const envelope=Float64Array.from({length:2*n},(_,i)=>Math.sin(Math.PI*(i+.5)/(2*n)))
const cache=new Map()
let info, controller, stream

function cosine(k,i){
  return Math.cos(Math.PI/n*(i+.5+half)*(k+.5))
}
function pcm(x){
  const r=Math.round(x)
  return Math.max(-32768,Math.min(32767,r-x===.5?r-(r&1):r))
}
function add(wave,k,level,at=0){
  for(let i=0;i<2*n;i++)wave[at+i]+=level*(cosine(k,i)*envelope[i])
}
function init(){
  const clips={}, {tones,keys:[first,second],level}=info
  const total=new Float64Array(2*n)
  tones.forEach(([k,a],i)=>{
    const tone=new Float64Array(2*n)
    add(tone,k,a)
    add(total,k,a)
    clips['tone'+i]=Int16Array.from(tone,pcm)
    clips['sum'+i]=Int16Array.from(total,pcm)
  })
  for(let i=0;i<6;i++){
    const wave=new Float64Array(i===5?3*n:2*n)
    add(wave,i?second:first,i<2?level:i===3?-level/2:level/2)
    if(i>=4)add(wave,second,-level/2,i===5?n:0)
    clips['beep'+i]=Int16Array.from(wave,pcm)
  }
  // Each cosine has an antisymmetric first half and a symmetric second half.
  for(let k=0;k<n;k++){
    for(let i=0;i<n;i++)bank[k*n+i]=cosine(k,i<half?i:n+i-half)
  }
  postMessage({clips})
}
function sum(row){
  const mix=new Float64Array(n)
  for(let k=0;k<n;k+=4){
    const a=row[k],b=row[k+1],c=row[k+2],d=row[k+3]
    if(!a&&!b&&!c&&!d)continue
    for(let i=0,j=k*n;i<n;i++,j++)
      mix[i]=mix[i]+a*bank[j]+b*bank[j+n]+c*bank[j+2*n]+d*bank[j+3*n]
  }
  // Mirror the sums and apply the common sine window once per sample.
  const wave=new Float64Array(2*n)
  for(let i=0;i<half;i++){
    wave[i]=mix[i]*envelope[i]
    wave[n-1-i]=-mix[i]*envelope[n-1-i]
    wave[n+i]=mix[half+i]*envelope[n+i]
    wave[2*n-1-i]=mix[half+i]*envelope[2*n-1-i]
  }
  return wave
}
async function levels(key,signal){
  if(cache.has(key))return cache.get(key)
  const response=await fetch('/fastlove/generated/levels/'+key+'.bin',{signal})
  if(!response.ok)throw Error('Missing levels '+key)
  const bytes=await response.arrayBuffer()
  const rows=key==='phrase'?new Float64Array(bytes):new Float32Array(bytes)
  if(cache.size===4)cache.delete(cache.keys().next().value)
  cache.set(key,rows)
  return rows
}
async function* passage(start,end,count,signal,scan){
  const first=Math.floor(start/n)
  let tail,block,size=0
  for(let j=first;j<=Math.ceil(end/n);j++){
    const key=count<n?'phrase':scan===undefined?Math.floor(j/info.chunk):'scan'+scan
    const rows=await levels(key,signal)
    signal.throwIfAborted()
    const waves=[0,1].map(ch=>{
      if(count===n){
        const a=((scan===undefined?j%info.chunk:j-first)*2+ch)*n
        return sum(rows.subarray(a,a+n))
      }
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
      :passage(start+skip,start+(info.length-1)*n,+name,signal)
  }
  try{
    const {value:pair,done}=await stream.next()
    postMessage({id,pair,done},pair?.map(x=>x.buffer)??[])
  }catch(error){
    if(error.name!=='AbortError')postMessage({id,error:error.message})
  }
}
