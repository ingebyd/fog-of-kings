// Combat plays short samples from site/art. Wood, brass and steel cues use
// oscillators. A missing sample stays silent or falls back to one of these.
const samples={clash:'swords',trap:'trap',disarm:'disarm',flag:'flag',king:'king'}
export function battleAudio(win=window,doc=document,music){
  let context,master,volume=.6,muted=false
  const buffers={}
  try{
    const saved=JSON.parse(win.localStorage.getItem('fog-of-kings.audio'))
    if(Number.isFinite(saved?.volume))volume=Math.min(1,Math.max(0,saved.volume))
    muted=saved?.muted===true
  }catch{}
  function unlock(){
    if(muted||!volume||doc.hidden)return
    try{if(win.navigator.audioSession)win.navigator.audioSession.type='playback'}catch{}
    try{
      if(!context){
        context=new win.AudioContext()
        master=context.createGain()
        master.connect(context.destination)
        for(const [cue,file] of Object.entries(samples))
          win.fetch?.('/art/'+file+'.mp3?v=3').then(r=>r.ok?r.arrayBuffer():Promise.reject())
            .then(data=>context.decodeAudioData(data)).then(b=>buffers[cue]=b).catch(()=>{})
      }
      master.gain.value=volume
      if(context.state!=='running')context.resume().catch(()=>{})
      music?.mix(context,master,true)
    }catch{}
  }
  for(const event of ['pointerdown','click','keydown','pageshow'])win.addEventListener(event,unlock)
  doc.addEventListener('visibilitychange',unlock)
  // The scene can finish loading after pageshow. Try now on browsers that
  // already permit playback, retaining the gesture handlers for blocked audio.
  unlock()
  const cues={
    lift:[[158,85,.14,.07]],
    land:[[105,52,.24,.14],[310,116,.09,.035]],
    clash:[[714,695,.75,.07],[1085,1060,.57,.05],[1872,1803,.33,.037],[268,60,.16,.13]],
    reveal:[[392,392,.35,.04],[784,780,.22,.02]],
    break:[[130,44,.42,.16],[1690,685,.16,.046],[847,521,.21,.06]],
    end:[[147,147,1.5,.09],[220,220,1.25,.06],[294,294,1.15,.055]]
  }
  function play(name){
    if(muted || !volume || doc.hidden || context?.state!=='running')return
    try{
      if(samples[name])music?.duck()
      if(buffers[name]){
        const source=context.createBufferSource()
        source.buffer=buffers[name]
        source.connect(master)
        source.start()
        return
      }
      for(const [pitch,end,length,level] of cues[name]??[]){
        const osc=context.createOscillator(),env=context.createGain(),now=context.currentTime
        osc.type=pitch<320?'triangle':'sine'
        osc.frequency.setValueAtTime(pitch,now)
        osc.frequency.exponentialRampToValueAtTime(end,now+length)
        env.gain.setValueAtTime(0,now)
        env.gain.linearRampToValueAtTime(level,now+.009)
        env.gain.exponentialRampToValueAtTime(.0001,now+length)
        osc.connect(env)
        env.connect(master)
        osc.start(now)
        osc.stop(now+length)
      }
    }catch{}
  }
  function set(value,off){
    volume=value
    muted=off
    if(master)master.gain.value=muted?0:volume
    try{win.localStorage.setItem('fog-of-kings.audio',JSON.stringify({volume,muted}))}catch{}
    if(muted||!volume){
      music?.mix(context,master,false)
      try{context?.suspend().catch(()=>{})}catch{}
      try{if(win.navigator.audioSession)win.navigator.audioSession.type='auto'}catch{}
      return
    }
    unlock()
  }
  return {get volume(){return volume},get muted(){return muted},set,play}
}
