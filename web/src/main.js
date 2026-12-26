import * as T from 'three'
import {BoardCamera,constrainView,minElevationDegrees,peipusZoomLimit,rankAngles,rankView} from './camera.js?v=tent'
import {crusaders,pickFigure,nearestRankZ,resetFigures,turnFigure} from './crusader.js?v=carry1'
import {previewMove} from './piece-move.js?v=3'

const $=s=>document.querySelector(s)
const buttons=[...document.querySelectorAll('[data-view]')]
for(const svg of document.querySelectorAll('button svg'))svg.setAttribute('viewBox','0 0 24 24')
// A lake board loads about this many files. More appear while modules load,
// so the bar only ever moves forward.
const bar=$('#loading i')
const usual=77
let done=0
T.DefaultLoadingManager.onProgress=(_,loaded,total)=>{
  done=Math.max(done,Math.min(.97,loaded/Math.max(total,usual)))
  bar.style.setProperty('--done',done)
  bar.ariaValueNow=Math.round(done*100)
}
async function start(){
  const renderer=new T.WebGLRenderer({canvas:$('canvas'),antialias:true,powerPreference:'high-performance'})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  renderer.shadowMap.autoUpdate=false
  renderer.shadowMap.needsUpdate=true
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.13
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(37,1,.045,130)
  const query=new URLSearchParams(location.search)
  const live=query.has('battle')
  const controls=new BoardCamera(camera,renderer.domElement)
  scene.background=new T.Color(0xb0c4cd)
  scene.fog=new T.Fog(0xb0c4cd,17,46)
  const sun=new T.DirectionalLight(0xffdda8,3.3)
  sun.position.set(-7,9,-5)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.normalBias=.012
  sun.shadow.bias=-.0002
  Object.assign(sun.shadow.camera,{top:8,bottom:-8,left:-8,right:8,near:1,far:28})
  scene.add(sun,new T.HemisphereLight(0xe0eeff,0xe2c4a0,1.45))
  const rim=new T.DirectionalLight(0xbcdfff,1.08)
  rim.position.set(3,4,5);scene.add(rim)
  const loader=new T.TextureLoader()
  // The archived plateau preview is optional and only available locally.
  const preview=!live && query.get('board')==='plateau'
    ? await import('./plateau.js').catch(()=>null) : null
  const lake=!preview
  const combat=!live && lake && query.get('study')==='duel'
  const swordStudy=!live && lake && query.get('study')==='sword'
  const faceStudy=!live && lake && query.get('study')==='faces'
  const swordPair=swordStudy && query.get('formation')!=='1'
  const study=!live && (swordPair || combat || query.get('study')===(lake?'shields':'novgorod'))
  const angles=lake && !study?[rankAngles[0],rankAngles[1],81]:rankAngles
  if(lake){
    camera.fov=26
    camera.near=.12
    camera.far=380
    document.body.classList.add('lake')
    document.title='Fog of Kings · Lake Peipus'
    $('header small').textContent='Lake Peipus · 1242'
    $('canvas').ariaLabel='Battle on the Ice, Novgorod against the Crusader Order'
    buttons[4].lastChild.textContent='Novgorod'
    buttons[4].title='Novgorod at 20° (5)'
    buttons[5].lastChild.textContent='Ranks'
    buttons[5].title='Both ranks at 41° (6)'
    buttons[6].title='Strength on bases at '+angles[2]+'° (7)'
    sun.position.set(-7,10,-7)
    sun.shadow.intensity=.53
    sun.color.set(0xffe2ce)
    sun.shadow.mapSize.set(3072,3072)
    scene.fog.color.set(0xd1d6e5)
  }
  const [board,roster]=await Promise.all([
    lake?import('./peipus.js?v=duel2').then(m=>m.peipus(scene,loader,combat,live)):preview.plateau(scene,loader),
    crusaders(scene,renderer,loader,study,lake,combat,swordStudy||faceStudy||live,live),
    study||lake?null:import('./army.js?v=rank').then(m=>m.armies(scene,loader,[-1]))
  ])
  const map=lake?board.reflection:board
  const knights=lake?roster.players:roster
  const transfer=roster.mover?previewMove(roster.mover,roster.contact,map,roster.motion.movingHem):null
  const moveButton=$('#move')
  if(transfer){
    moveButton.hidden=false
    moveButton.onclick=()=>{
      if(transfer.start())moveButton.setAttribute('aria-disabled','true')
    }
  }
  let fight
  if(combat){
    document.body.classList.add('combat')
    document.title='Fog of Kings · Rank reveal'
    $('canvas').ariaLabel='Rank reveal, Novgorod against the Crusader Order'
    $('header small').textContent='Lake Peipus · Rank reveal'
    for(const [i,name] of ['Duel','Reverse','High'].entries()){
      buttons[i+4].lastChild.textContent=name
      buttons[i+4].title=name+' ('+(i+5)+')'
    }
    roster.showBanners(false)
    const {duel}=await import('./duel.js?v=plates4')
    fight=duel(scene,roster,board,$('#fight'),query.get('side')==='order')
  }else if(study){
    buttons[4].lastChild.textContent='Pair'
    buttons[4].title='Novgorod warrior and Crusader (5)'
    buttons[5].lastChild.textContent='Back'
    buttons[5].title='Back at 41° (6)'
    $('canvas').ariaLabel=(lake?'Lake Peipus':'Stone Plateau')+', Novgorod warrior and Crusader'
  }
  if(!lake)(await import('./landscape.js')).landscape(scene,map)
  const target=new T.Vector3()
  const showInsignia=!live && lake && query.get('study')==='insignia'
  let active=showInsignia?6:study || location.hash==='#crusader'?4:0,flight=null,dirty=true
  const rad=T.MathUtils.degToRad
  let playback,reverse=false,formationView=false
  controls.setView(false,false,lake&&!study?40:20)
  function switchView(order,replay,armySize,deploying=false){
    const changed=reverse!==order
    const changeAngle=formationView!==deploying
    formationView=deploying
    reverse=order
    controls.setView(order,replay,armySize)
    buttons[4].lastChild.textContent=order?'Order':'Novgorod'
    buttons[4].title=buttons[4].lastChild.textContent+' at 20° (5)'
    if(changed)preset(active<0?0:active,true)
    else if(changeAngle && active===0)preset(0,deploying)
    dirty=true
  }
  function highlight(n){
    active=n
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(n===i)))
  }
  function move(yaw,elevation,distance,look,instant=false,absolute=false){
    if(reverse && !absolute){
      yaw+=Math.PI
      look.x*=-1
      look.z*=-1
    }
    const from=controls.getAzimuthalAngle()
    const delta=Math.atan2(Math.sin(yaw-from),Math.cos(yaw-from))
    flight={at:performance.now(),from,delta,height:Math.PI/2-controls.getPolarAngle(),
      elevation,distance,d:controls.getDistance(),a:controls.target.clone(),look}
    if(instant) fly(1)
  }
  function fly(t){
    const f=flight
    const k=t*t*(3-2*t)
    controls.target.lerpVectors(f.a,f.look,k)
    camera.position.setFromSphericalCoords(T.MathUtils.lerp(f.d,f.distance,k),
      Math.PI/2-T.MathUtils.lerp(f.height,f.elevation,k),f.from+f.delta*k).add(controls.target)
    controls.update()
    if(t>=1)flight=null
    dirty=true
  }
  function preset(index,instant=false){
    const narrow=1/camera.aspect
    // See between all four rows while the plates arrive. A manual orbit
    // cancels the preset, so the start of play never undoes the user's view.
    if(formationView && index===0){
      highlight(0)
      const stacked=innerWidth<=1300
      const distance=Math.max(stacked?31:28,26*narrow,innerHeight<550?36:0)
      move(0,rad(62),distance,new T.Vector3(0,.35,stacked?-.38:0),instant)
      return
    }
    if(index>=4){
      highlight(index)
      if(combat){
        const yaw=[-52,65,-37][index-4]
        move(rad(yaw),rad([38,21,60][index-4]),Math.max(5.9,6.2*narrow),new T.Vector3(.5,.66,0),instant)
        return
      }
      if(study){
        knights.forEach(figure=>figure.rotation.set(0,index===4?0:Math.PI,0))
        renderer.shadowMap.needsUpdate=true
        const distance=lake?Math.max(4.55,4.9*narrow):Math.max(3.45,3.98*narrow)
        const x=lake?0:(index===4?-.11:.11)
        move(0,rad(rankAngles[index-4]),distance,new T.Vector3(x,.71,lake ? .5 : nearestRankZ),instant)
        return
      }
      if(!instant && !live){
        resetFigures(knights)
        renderer.shadowMap.needsUpdate=true
      }
      const {elevation,distance,look}=rankView(camera,nearestRankZ,angles[index-4])
      move(0,elevation,distance,look,instant)
      return
    }
    const [yaw,elev,d,y,z]=[
      lake?[24,30,Math.max(22.8,32*narrow),.08,1.65]:[6,46,Math.max(17.6,22*narrow),.05,1.22],
      [0,minElevationDegrees,Math.max(12,4.2+(lake?26:18)*narrow),.38,.84],
      [44,29,lake?Math.max(24.5,35*narrow):Math.max(17.1,24.4*narrow),.08,1.32],
      [0,89.94,lake?Math.max(29,27*narrow):Math.max(20.5,18.4*narrow),0,.79]
    ][index]
    highlight(index)
    move(rad(yaw),rad(elev),d,new T.Vector3(0,y,z),instant)
  }
  function resize(){
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.75))
    renderer.setSize(innerWidth,innerHeight,false)
    camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()
    if(lake)controls.maxDistance=peipusZoomLimit(camera.aspect)
    if(active>=0)preset(active,true)
    dirty=true
  }
  resize()
  if(faceStudy){
    switchView(true,false,40)
    highlight(-1)
    move(0,rad(20),Math.max(5.4,7/camera.aspect),new T.Vector3(0,.85,-1.65),true)
  }
  let inspect
  if(lake && !study){
    const {setupLegend,unitHint}=await import('./unit-legend.js?v=5')
    const {pieceCard}=await import('./piece-card.js')
    if(!live)setupLegend($('#legend'),$('#insignia'),showInsignia)
    const pick=e=>pickFigure(knights,rayAt(e))
    inspect=pieceCard(renderer.domElement,pick,camera,()=>reverse?'order':'novgorod')
    unitHint(renderer.domElement,e=>pick(e)?.userData.unit)
  }
  if(transfer && query.get('study')==='move'){
    highlight(-1)
    move(rad(61),rad(22),Math.max(5.65,4.4/camera.aspect),
      new T.Vector3(roster.mover.position.x,.82,roster.mover.position.z-.5),true)
  }
  if(combat && query.get('view')==='table'){
    highlight(-1)
    move(rad(6),rad(42),Math.max(12,26/camera.aspect),new T.Vector3(4.8,.65,-1.3),true)
  }
  window.addEventListener('resize',resize)
  controls.addEventListener('change',()=>{dirty=true})
  controls.addEventListener('start',()=>{flight=null;highlight(-1)})
  controls.addEventListener('end',()=>{dirty=true})
  buttons.forEach((b,i)=>b.onclick=()=>preset(i))
  $('#hide').onclick=$('#show').onclick=()=>document.body.classList.toggle('hidden')
  $('#full').onclick=async()=>{
    if(document.fullscreenElement)await document.exitFullscreen()
    else if(document.fullscreenEnabled)await document.documentElement.requestFullscreen()
    else document.body.classList.toggle('hidden')
  }
  window.addEventListener('keydown',e=>{
    if(live||e.repeat||e.ctrlKey||e.altKey||e.metaKey)return
    if(/^Digit[1-7]$/.test(e.code))preset(Number(e.code.slice(-1))-1)
    if(e.code==='KeyH')$('#hide').click()
    if(e.code==='KeyF')$('#full').click()
    if(e.code==='Escape')document.body.classList.remove('hidden')
  })
  function rayAt(e){
    const ray=new T.Raycaster()
    ray.setFromCamera({x:e.clientX/innerWidth*2-1,y:1-e.clientY/innerHeight*2},camera)
    return ray.ray
  }
  const turn=combat||live?null:turnFigure(renderer.domElement,knights,rayAt,()=>{
    renderer.shadowMap.needsUpdate=true
    dirty=true
  })
  $('canvas').addEventListener('dblclick',e=>{
    if(combat)return preset(4)
    // In a battle the second double-click returns to the whole board.
    if(live && controls.getDistance()<14)return preset(0)
    const ray=rayAt(e)
    const knight=pickFigure(knights,ray)
    if(knight){
      highlight(-1)
      return move(live?controls.getAzimuthalAngle():0,rad(minElevationDegrees),Math.max(3.4,2.4/camera.aspect)*(lake?1.45:1),knight.position.clone().setY(.72),false,true)
    }
    const point=ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),target)
    if(!point||Math.max(Math.abs(point.x),Math.abs(point.z))>5.4)return
    highlight(-1)
    move(controls.getAzimuthalAngle(),Math.PI/2-controls.getPolarAngle(),Math.min(4,controls.getDistance()),point.clone().setY(.46),false,true)
  })
  let running=false,elapsed=0,lastPose=0
  if(lake){
    const bannerButton=$('#banners')
    if(query.has('shield')){
      const url=new URL(location.href)
      url.searchParams.delete('shield')
      history.replaceState(history.state,'',url)
    }
    function banners(visible){
      roster.showBanners(visible)
      bannerButton.setAttribute('aria-pressed',String(visible))
      bannerButton.title=visible?'Restore equipment (B)':'Show all banners (B)'
      renderer.shadowMap.needsUpdate=true
      dirty=true
    }
    if(!combat)banners(!live && query.get('banners')==='1')
    bannerButton.onclick=()=>{
      if(live)return
      const visible=bannerButton.ariaPressed!=='true'
      banners(visible)
      const url=new URL(location.href)
      if(visible)url.searchParams.set('banners','1')
      else url.searchParams.delete('banners')
      history.replaceState(history.state,'',url)
    }
    const toggle=$('#motion')
    function play(on){
      running=on
      toggle.title=(on?'Pause':'Play')+' idle animations (I)'
      toggle.setAttribute('aria-label',toggle.title)
      toggle.querySelector('path').setAttribute('d',on?'M8 5v14M16 5v14':'M6 4l13 8-13 8z')
    }
    play(!matchMedia('(prefers-reduced-motion: reduce)').matches)
    toggle.onclick=()=>play(!running)
    window.addEventListener('keydown',e=>{
      if(live || e.repeat || e.ctrlKey || e.metaKey || e.altKey)return
      if(e.code==='KeyI')toggle.click()
      if(combat){
        if(e.code==='KeyM')$('#fight button').click()
        return
      }
      if(e.code==='KeyB')bannerButton.click()
      if(e.code==='KeyM' && transfer)moveButton.click()
    })
  }
  if(live){
    document.body.classList.add('match')
    Object.assign($('header a'),{href:'/connect',title:'Back to the arena'})
    const {watchBattle}=await import('./battle-player.js')
    playback=watchBattle(query.get('battle'),roster,switchView,board.rippleAge)
  }
  let previous=performance.now()
  function loop(now){
    const delta=(now-previous)/1000
    const dt=Math.min(.05,delta)
    previous=now
    turn?.(dt)
    const playingFrame=playback?.update(dt)
    if(playingFrame)dirty=true
    if(playingFrame==='motion')renderer.shadowMap.needsUpdate=true
    const duelFrame=fight?.update(dt)
    if(duelFrame){
      if(duelFrame.refreshPose)renderer.shadowMap.needsUpdate=true
      dirty=true
    }
    const moved=transfer?.update(dt)
    if(moved){
      renderer.shadowMap.needsUpdate=true
      dirty=true
      if(!transfer.moving){
        moveButton.removeAttribute('aria-disabled')
        moveButton.dataset.return=String(transfer.advanced)
        moveButton.querySelector('span').textContent=transfer.advanced?'Return':'Move'
        moveButton.title=transfer.advanced?'Return the shield bearer (M)':'Move the rightmost Novgorod shield bearer (M)'
      }
    }
    if(flight)fly(T.MathUtils.clamp((now-flight.at)/680,0,1))
    else {
      controls.advance(dt)
    }
    if(running && !document.hidden){
      elapsed+=Math.min(delta,.15)
      // Follow the camera at full rate. Cap idle-only redraws at 30 fps.
      if(dirty || elapsed-lastPose>=1/30-.001){
        roster.motion.update(elapsed)
        lastPose=elapsed
        dirty=true
      }
    }
    if(dirty){
      constrainView(camera,controls.target,controls.view)
      if(lake)roster.update(camera,moved||playingFrame==='motion')
      scene.fog.near=controls.getDistance()+(lake?4:1)
      scene.fog.far=scene.fog.near+(lake?46:28)
      playback?.align(camera)
      renderer.render(scene,camera)
      fight?.place(camera)
      playback?.place(camera)
      inspect?.()
      dirty=false
    }
    requestAnimationFrame(loop)
  }
  loop(previous)
  bar.style.setProperty('--done',1)
  const cover=$('#loading')
  cover.classList.add('ready')
  setTimeout(()=>cover.remove(),700)
}
start().catch(error=>{
  console.error(error)
  $('#loading p').textContent='Could not load the board. '+error.message
})
