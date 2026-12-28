import * as T from 'three'
import {BoardCamera,constrainView,minElevationDegrees,peipusZoomLimit,rankAngles,rankView} from './camera.js?v=tent'
import {crusaders,pickFigure,nearestRankZ,resetFigures,turnFigure} from './crusader.js?v=halberd1'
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
  const match=live?await (await import('./battle-entry.js')).battlefield:null
  const liveVienna=match?.era==='vienna' || (query.get('battle')==='exhibition' && query.get('era')==='vienna')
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
  const studyName=!live && lake?query.get('study'):null
  const polishArmy=studyName==='poland'
  const ottomanArmy=studyName==='ottomans'
  const armyStudy=polishArmy||ottomanArmy
  const battlefield=studyName==='vienna'
  const both=battlefield && query.get('pieces')!=='0'
  const kneeling=both && query.has('kneel')
  const vienna=battlefield||armyStudy||liveVienna
  if(vienna){
    document.body.classList.add('vienna')
    if(liveVienna){
      document.title='Fog of Kings · Vienna · 1683'
      $('header small').textContent='Vienna · 1683'
      $('canvas').ariaLabel='Vienna, Poland against the Ottoman Empire'
    }
    controls.maxPolarAngle=T.MathUtils.degToRad(88)
    sun.position.set(-6,9,-4)
    sun.color.set(0xffe4b9)
    sun.shadow.intensity=.82
    rim.color.set(0xffe6c7)
    rim.intensity=.43
    const glint=new T.DirectionalLight(0xffdb9c,1.28)
    glint.position.set(-3,4,-9)
    scene.add(glint)
    scene.background.set(0x241612)
    scene.fog.color.set(0x39231a)
  }
  const armySize=liveVienna?match.size:vienna && query.get('size')==='20'?20:40
  const pancerny=studyName==='pancerny'||studyName==='pancerni'
  const janissary=studyName==='janissary'||studyName==='janissaries'
  const pair=studyName==='archer-pair'
  const archer=pair||studyName==='archer'||studyName==='archers'
  const sipahi=studyName==='sipahi'||studyName==='sipahis'
  const ottoman=janissary||archer||sipahi||ottomanArmy
  const solo=studyName==='halberdier'||studyName==='pancerny'||studyName==='janissary'||studyName==='archer'||studyName==='sipahi'
  const isolated=solo || polishArmy || ottoman || battlefield
  const resting=studyName==='halberdier' && query.get('pose')==='rest'
  const infantry=studyName==='halberdier' || pancerny || studyName==='halberdiers'
  const miniatureStudy=infantry || studyName==='hussars' || polishArmy || ottoman || battlefield
  if(miniatureStudy){
    document.body.classList.add('miniature-preview')
    const unit=battlefield?'Vienna · 1683':ottomanArmy?'Ottoman Army':sipahi?(solo?'Ottoman Sipahi':'Ottoman Sipahis'):
      archer?(solo?'Ottoman Archer':'Ottoman Archers'):janissary?(solo?'Ottoman Janissary':'Ottoman Janissaries'):
      polishArmy?'Polish Army':pancerny?(solo?'Polish Pancerny':'Polish Pancerni'):
      solo?'Polish Halberdier':infantry?'Polish Halberdiers':'Winged Hussars'
    document.title='Fog of Kings · '+unit
    $('header small').textContent=unit+(battlefield?'':armyStudy?' · '+armySize+' pieces':pair?' · Bow poses':solo?' · Miniature':' · Formation study')
    $('canvas').ariaLabel=unit+(battlefield?' battlefield':armyStudy?' at Vienna':isolated?' on the training board':' facing Novgorod on the training board')
    function link(label,view){
      const switcher=document.createElement('button')
      switcher.textContent=label
      switcher.style.width='103px'
      switcher.onclick=()=>location.search='?study='+view
      $('aside').prepend(switcher)
    }
    if(isolated){
      $('#banners').remove()
      if(battlefield && (!both || kneeling))$('#motion').remove()
    }
    if(battlefield){
      buttons[1].lastChild.textContent='Camp'
      buttons[1].title='Field camp (2)'
      $('footer p:last-of-type').textContent='Drag to orbit  ·  Scroll to zoom  ·  Right drag / WASD to pan  ·  H to hide controls'
      if(!kneeling){
        link('Ottomans','ottomans')
        link('Polish army','poland')
      }
      link(both?'Empty field':'Both armies',both?'vienna&pieces=0':'vienna')
    }else if(ottoman){
      if(archer)link(pair?'Six faces':'Compare',pair?'archers':'archer-pair')
      if(!ottomanArmy)link(solo?'Six faces':'Single',sipahi?(solo?'sipahis':'sipahi'):archer?(solo?'archers':'archer'):(solo?'janissaries':'janissary'))
      if(!sipahi)link('Sipahi','sipahi')
      if(!archer)link('Archer','archer')
      if(!janissary)link('Janissary','janissary')
    }else if(polishArmy){
      link('Ottomans','ottomans&size='+armySize)
      link('Pancerny','pancerny')
      link('Halberdier','halberdier')
      link('Hussars','hussars')
    }else if(solo){
      link('Formation',pancerny?'pancerni':'halberdiers')
      if(pancerny)link('Halberdier','halberdier')
      else link(resting?'Carry':'Musket rest',resting?'halberdier':'halberdier&pose=rest')
    }else if(infantry){
      if(pancerny)link('Halberdiers','halberdiers')
      else link('Hussars','hussars')
      link('Single',pancerny?'pancerny':'halberdier')
    }else link('Halberdiers','halberdiers')
    if(!pancerny && infantry)link(solo?'Pancerny':'Pancerni',solo?'pancerny':'pancerni')
    if(ottomanArmy)link('Polish army','poland&size='+armySize)
    if(armyStudy){
      const other=armySize===40?20:40
      link(other+' pieces',studyName+'&size='+other)
      link('Battlefield','vienna')
    }else if(!battlefield)link('Army',ottoman?'ottomans':'poland')
    const views=both?['Field','Poland','Ottomans']:battlefield?['Field','Cannon','Wagon']:armyStudy?['Army','Front','Faces']:pair?['Both','Back','Low bow']:solo?['Figure','Back','Faces']:ottoman?['Company','Back','Faces']:
      [pancerny?'Pancerni':infantry?'Halberdiers':'Hussars','Ranks','Faces']
    for(const [i,name] of views.entries()){
      buttons[i+4].lastChild.textContent=name
      buttons[i+4].title=name+' ('+(i+5)+')'
    }
  }
  const [board,roster]=await Promise.all([
    vienna?import('./vienna.js?v=13').then(m=>m.vienna(scene,loader,renderer)):
      lake?import('./peipus.js?v=duel2').then(m=>m.peipus(scene,loader,combat,live||isolated)):preview.plateau(scene,loader),
    battlefield&&!both?{players:[]}:crusaders(scene,renderer,loader,study,lake,combat,swordStudy||faceStudy||miniatureStudy||live,live,
      miniatureStudy||liveVienna?{isolated:isolated||liveVienna,deploy:(...args)=>import('../hussar/formation.js?v=idle2').then(m=>
        both||liveVienna?m.deployVienna(...args,armySize,live||kneeling):
        ottoman?m.deployOttomans(...args,{solo,archer,pair,sipahi,army:ottomanArmy,size:armySize}):
        solo?m.deploySingle(...args,{resting,pancerny}):m.deployHussars(...args,studyName,armySize))}:null),
    study||lake?null:import('./army.js?v=rank').then(m=>m.armies(scene,loader,[-1]))
  ])
  const map=lake?board.reflection:board
  if(liveVienna){
    roster.vienna=true
    roster.players=roster.opponent.players
  }
  if(solo)map.copy(roster.opponent.figures[0].position).setW(0)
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
  let active=showInsignia?6:study || miniatureStudy || location.hash==='#crusader'?4:0,flight=null,dirty=true
  if(battlefield && query.get('view')==='camp')active=1
  const rad=T.MathUtils.degToRad
  let playback,reverse=false,formationView=false
  let faceFile=infantry||ottoman&&!ottomanArmy?1:4
  controls.setView(false,isolated,lake&&!study?armySize:20)
  function switchView(order,replay,armySize,deploying=false){
    const changed=reverse!==order
    const changeAngle=formationView!==deploying
    formationView=deploying
    reverse=order
    controls.setView(order,replay,armySize)
    buttons[4].lastChild.textContent=liveVienna?(order?'Ottomans':'Poland'):order?'Order':'Novgorod'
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
    if(battlefield){
      highlight(index)
      if(kneeling && index>=4){
        const row=index===4?0:index===5?1:-1
        move(rad(row?-18:0),rad(row?17:31),Math.max(row?4:6.4,12.4*narrow),new T.Vector3(0,.45,2.68+row*.95),instant)
        return
      }
      // Keep the engraved plate clear of the toolbar in the field preset.
      const footer=$('footer').getBoundingClientRect()
      const margin=footer.height?Math.max(0,(innerHeight-footer.top+10)/innerHeight-.045):0
      const [yaw,elev,d,x,y,z]=[
        [22,36,Math.max(22,33*narrow),0,.12,1],
        [-30,6.5,Math.max(24,31*narrow),0,1.25,0],
        [44,32,Math.max(23,35*narrow),0,.12,1.25],
        [0,89.94,Math.max(28.5,25*narrow),0,0,.52],
        both?[0,53,Math.max(23+21*margin,28.4*narrow),0,.58,.82+6.9*margin]:[0,45,Math.max(19.05+19*margin,28.4*narrow),0,.04,1.04+6.9*margin],
        both?[170,37,Math.max(15,27*narrow),0,.67,2.9]:[-18,34,Math.max(4.8,5*narrow),-2,.24,.08],
        both?[-10,37,Math.max(15,27*narrow),0,.67,-2.9]:[12,31,Math.max(4.8,5*narrow),2,.24,.08]
      ][index]
      move(rad(yaw),rad(elev),d,new T.Vector3(x,y,z),instant)
      return
    }
    // See between all four rows while the plates arrive. A manual orbit
    // cancels the preset, so the start of play never undoes the user's view.
    if(formationView && index===0){
      highlight(0)
      const stacked=innerWidth<=1300
      const distance=Math.max(stacked?31:28,26*narrow,innerHeight<550?36:0)
      move(0,rad(62),distance,new T.Vector3(0,.35,stacked?-.38:0),instant)
      return
    }
    if(armyStudy && index===3){
      highlight(index)
      // Reserve room above the rear files for the preview controls.
      move(0,rad(89.94),Math.max(31.5,27*narrow),new T.Vector3(0,0,.22),instant)
      return
    }
    if(armyStudy && (index===1 || index===4)){
      // Both sides of the isolated formation are available for inspection.
      const rear=index===1
      if(!instant){
        for(const p of roster.opponent.figures)p.rotation.y=0
        renderer.shadowMap.needsUpdate=true
      }
      highlight(index)
      const middle=armySize===40?-3:-4
      const distance=Math.max(armySize===40?14.8:12.5,26.5*narrow)
      move(rad(rear?170:-10),rad(37),distance,new T.Vector3(0,rear?.9:.67,middle+(rear?-.1:.1)),instant)
      return
    }
    if(index>=4){
      if(pair){
        highlight(index)
        for(const p of roster.opponent.figures)p.rotation.y=0
        renderer.shadowMap.needsUpdate=true
        const close=index===6
        move(rad(close?72:index===4?31:149),rad(close?18:19),
          Math.max(close?2.8:5.25,(close?3.2:5.4)*narrow),new T.Vector3(close?.7:0,.77,.5),instant)
        return
      }
      if(solo){
        const piece=roster.opponent.figures[0]
        const portrait=index===6
        if(!instant){
          if(portrait && active===6)roster.opponent.nextFace()
          piece.rotation.y=0
          renderer.shadowMap.needsUpdate=true
        }
        highlight(index)
        const look=piece.position.clone().setY(portrait?(ottoman?1.32:1.23):sipahi?.77:ottoman?.71:.69)
        if(resting && !portrait && index===4)look.z+=.35
        const distance=portrait?Math.max(1.32,1.1*narrow):Math.max(janissary?4.98:4.65,(resting?4:2.6)*narrow)
        move(rad([resting?-64:sipahi?-18:archer?-14:8,180,0][index-4]),rad(sipahi?13:20),distance,look,instant)
        return
      }
      if(miniatureStudy){
        highlight(index)
        if(index===6 && !instant){
          const first=armyStudy?0:infantry||ottoman?2:3
          const last=9-first
          faceFile=faceFile===last?first:faceFile+1
        }
        if(!instant && index!==6){
          for(const p of roster.opponent.figures)p.rotation.y=0
          renderer.shadowMap.needsUpdate=true
        }
        const front=roster.opponent.figures[0].position.z
        if(ottoman && !ottomanArmy){
          if(index===6)move(0,rad(20),Math.max(1.5,1.7*narrow),new T.Vector3(faceFile-4.5,1.32,front),instant)
          else move(rad(index===4?-7:173),rad(20),Math.max(5.4,14.4*narrow),new T.Vector3(0,.74,front),instant)
          return
        }
        if(armyStudy){
          const hussar=polishArmy && (faceFile<2||faceFile>7)
          if(index===6)move(0,rad(20),Math.max(1.5,1.7*narrow),new T.Vector3(faceFile-4.5,hussar?1.19:ottomanArmy?1.32:1.28,front),instant)
          else move(rad(-12),rad(22),Math.max(8.5,12*narrow),new T.Vector3(-.28,.92,front-.48),instant)
          return
        }
        const [yaw,angle,distance,x,y,z]=[
          [-6,20,Math.max(infantry?6.5:6.1,9.5*narrow),-.05,infantry?.88:.82,-1.63],
          [10,42,Math.max(12,26*narrow),0,.73,-2.95],
          [0,20,Math.max(1.4,1.7*narrow),faceFile-4.5,1.23,-1.46]
        ][index-4]
        move(rad(yaw),rad(angle),distance,new T.Vector3(x,y,z),instant)
        return
      }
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
  if(lake && !study && !isolated){
    const {setupLegend,unitHint}=await import('./unit-legend.js?v=5')
    const {pieceCard}=await import('./piece-card.js')
    if(!live)setupLegend($('#legend'),$('#insignia'),showInsignia)
    const pick=e=>pickFigure(knights,rayAt(e))
    inspect=pieceCard(renderer.domElement,pick,camera,()=>reverse?'order':'novgorod',liveVienna)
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
  function toggleControls(){
    document.body.classList.toggle('hidden')
    if(battlefield && active===4)preset(4)
  }
  $('#hide').onclick=$('#show').onclick=toggleControls
  $('#full').onclick=async()=>{
    if(document.fullscreenElement)await document.exitFullscreen()
    else if(document.fullscreenEnabled)await document.documentElement.requestFullscreen()
    else toggleControls()
  }
  window.addEventListener('keydown',e=>{
    if(live||e.repeat||e.ctrlKey||e.altKey||e.metaKey)return
    if(/^Digit[1-7]$/.test(e.code))preset(Number(e.code.slice(-1))-1)
    if(e.code==='KeyH')$('#hide').click()
    if(e.code==='KeyF')$('#full').click()
    if(e.code==='Escape' && document.body.classList.contains('hidden'))toggleControls()
  })
  function rayAt(e){
    const ray=new T.Raycaster()
    ray.setFromCamera({x:e.clientX/innerWidth*2-1,y:1-e.clientY/innerHeight*2},camera)
    return ray.ray
  }
  const rotatable=kneeling?[]:miniatureStudy && roster.opponent?[...roster.opponent.figures,...knights]:knights
  const turn=combat||live?null:turnFigure(renderer.domElement,rotatable,rayAt,()=>{
    renderer.shadowMap.needsUpdate=true
    dirty=true
  })
  $('canvas').addEventListener('dblclick',e=>{
    if(combat)return preset(4)
    // In a battle the second double-click returns to the whole board.
    if(live && controls.getDistance()<14)return preset(0)
    const ray=rayAt(e)
    const knight=pickFigure(rotatable,ray)
    if(knight){
      if(solo)return preset(4)
      highlight(-1)
      if(knight.userData.hussar || knight.userData.ottoman){
        return move(both?knight.rotation.y:0,rad(20),Math.max(4.25,2.6/camera.aspect),knight.position.clone().setY(.8),false,true)
      }
      return move(live?controls.getAzimuthalAngle():0,rad(minElevationDegrees),Math.max(3.4,2.4/camera.aspect)*(lake?1.45:1),knight.position.clone().setY(.72),false,true)
    }
    const point=ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),target)
    if(!point||Math.max(Math.abs(point.x),Math.abs(point.z))>5.4)return
    highlight(-1)
    move(controls.getAzimuthalAngle(),Math.PI/2-controls.getPolarAngle(),Math.min(4,controls.getDistance()),point.clone().setY(.46),false,true)
  })
  let running=false,elapsed=0,lastPose=0
  if(lake && !isolated && !liveVienna){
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
    window.addEventListener('keydown',e=>{
      if(live || e.repeat || e.ctrlKey || e.metaKey || e.altKey)return
      if(combat){
        if(e.code==='KeyM')$('#fight button').click()
        return
      }
      if(e.code==='KeyB')bannerButton.click()
      if(e.code==='KeyM' && transfer)moveButton.click()
    })
  }
  const toggle=$('#motion')
  if(lake && toggle){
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
    })
  }
  if(vienna && !live){
    const {battleMusic,viennaScore}=await import('./music.js')
    const {battleAudio,soundButton}=await import('./battle-audio.js?v=sabres2')
    const music=battleMusic(window,document,viennaScore)
    const audio=battleAudio(window,document,music,{vienna:true,effects:kneeling?['clash']:[]})
    soundButton(audio)
    if(kneeling){
      const {viennaStudy}=await import('./vienna-study.js?v=audio2')
      fight=viennaStudy(roster.opponent.players,$('#fight'),audio)
    }
    music.playback(true)
  }
  if(live){
    document.body.classList.add('match')
    Object.assign($('header a'),{href:'/connect',title:'Back to the arena'})
    const {watchBattle}=await import('./battle-player.js?v=idle')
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
        roster.motion?.update(elapsed)
        lastPose=elapsed
        dirty=true
      }
    }
    if(dirty){
      constrainView(camera,controls.target,controls.view,miniatureStudy?1.45:.85)
      roster.opponent?.update(camera,lastPose)
      if(lake && !isolated && !liveVienna)roster.update(camera,moved||playingFrame==='motion')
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
