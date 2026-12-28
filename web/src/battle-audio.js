import {sabreGap} from './duel-motion.js'

// Combat plays short samples from site/art. Wood, brass and steel cues use
// oscillators. A missing sample stays silent or falls back to one of these.
const samples={clash:'swords',trap:'trap',disarm:'disarm',flag:'flag',king:'king'}
export function battleAudio(win=window,doc=document,music,{vienna=false,effects=Object.keys(samples)}={}){
  const files=vienna?{...samples,clash:'sabres'}:samples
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
        for(const cue of effects)
          win.fetch?.('/art/'+files[cue]+'.mp3?v='+(files[cue]==='sabres'?4:3)).then(r=>r.ok?r.arrayBuffer():Promise.reject())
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
      if(files[name])music?.duck()
      const sabre=vienna && (name==='clash'||name==='riposte')
      const buffer=buffers[sabre?'clash':name]
      if(buffer){
        const source=context.createBufferSource()
        source.buffer=buffer
        source.connect(master)
        // Let the replay clock handle the gap, including pauses and speed changes.
        if(!sabre)source.start()
        else if(name==='clash')source.start(0,0,sabreGap)
        else source.start(0,sabreGap)
        return
      }
      const fallback=sabre?cues.clash:cues[name]
      for(const [pitch,end,length,level] of fallback??[]){
        const osc=context.createOscillator(),env=context.createGain(),now=context.currentTime
        const rate=sabre?(name==='clash'?.62:.73):1
        osc.type=pitch<320?'triangle':'sine'
        osc.frequency.setValueAtTime(pitch*rate,now)
        osc.frequency.exponentialRampToValueAtTime(end*rate,now+length)
        env.gain.setValueAtTime(0,now)
        env.gain.linearRampToValueAtTime(level,now+.009)
        env.gain.exponentialRampToValueAtTime(.0001,now+length*(sabre?.42:1))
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

export function soundButton(audio){
  const sound=document.querySelector('#sound')
  function mixer(){
    const off=audio.muted||!audio.volume
    sound.title=off?'Turn sound on':'Mute sound'
    sound.setAttribute('aria-label',sound.title)
    document.querySelector('#waves').setAttribute('d',off?'M16 9l6 6m0-6l-6 6':'M16 9q3 3 0 6m3-9q6 6 0 12')
  }
  sound.onclick=()=>{
    audio.set(audio.volume||.6,audio.volume>0 && !audio.muted)
    mixer()
  }
  mixer()
}
