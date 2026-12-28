import {prepareMail} from "./mail.js"
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { contacts } from './objects.js'
import { insignia, strengthPlate } from './insignia.js?v=types5'

export const nearestRankZ = 4.5

export function resetFigures(figures) {
  for (const figure of figures) figure.rotation.set(0, Math.PI, 0)
}

// Standard.Portrait uses a swallowtail within the general's 1024 x 1536 painting.
// Pull in the lower left corner to keep the painted gauntlets out of the banner.
function portraitUVs(uv, {width, height}) {
  for (let i = 0; i < uv.count; i++) {
    const u = (uv.getX(i) * 1024 - 640) / 244
    const v = (uv.getY(i) * 1536 - 205) / 437
    const left = 16 + 11 * T.MathUtils.smoothstep(v, .55, .71)
    uv.setXY(i, T.MathUtils.lerp(left, 101, u) / width, (6 + 164 * v) / height)
  }
}

export async function crusaders(scene, renderer, loader, study = false, lake = false, combat = false, swordStudy = false, live = false, opponent = null) {
  const gltf = new GLTFLoader()
  const sides=opponent?['novgorod']:['novgorod','crusader']
  const [knight, bearer, atlas, shields] = await Promise.all([
    opponent ? null : gltf.loadAsync('art/crusader.glb'),
    study || lake ? gltf.loadAsync('art/novgorod.glb?v=guard3') : null,
    study || lake ? null : loader.loadAsync('art/portraits.webp'),
    lake && !opponent?.isolated ? Promise.all(sides.map(name => gltf.loadAsync('art/'+name+'-shield.glb?v=3'))) : null
  ])
  await Promise.all([knight && prepareMail(knight.scene,"crusader"),bearer && !opponent?.isolated && prepareMail(bearer.scene,"novgorod")])
  if (atlas) {
    atlas.flipY = false
    atlas.colorSpace = T.SRGBColorSpace
    atlas.anisotropy = 4
  }
  // The base is centred 18 mm to the left of the master origin.
  // Keep its centre on the tile as the entire assembly turns.
  function mount({scene: model}) {
    const pivot = new T.Group()
    pivot.scale.setScalar(1.36)
    model.position.set(.018, .062, 0)
    model.traverse(prepare)
    pivot.add(model)
    return pivot
  }

  // Supply reflections locally so the other troops and board retain their light.
  const room = new RoomEnvironment()
  const pmrem = new T.PMREMGenerator(renderer)
  const env = pmrem.fromScene(room, .035).texture
  pmrem.dispose()
  room.dispose()
  function prepare(mesh) {
    if (!mesh.isMesh) return
    mesh.castShadow = mesh.receiveShadow = true
    const m = mesh.material
    if (atlas && !lake && m.name === 'Standard.Portrait') portraitUVs(mesh.geometry.attributes.uv, atlas.image)
    m.envMap = env
    m.envMapIntensity = m.metalness > .4 ? .38 : .13
    m.envMapRotation.y = .72
    for (const t of [m.map, m.normalMap, m.roughnessMap]) {
      if (t) t.anisotropy = 4
    }
  }
  const pivot = knight && mount(knight), blue = bearer && mount(bearer)
  if (lake) {
    const otherArmy=opponent?.deploy(scene,env,blue.getObjectByName('Base'))
    if(opponent?.isolated)return {players:[],opponent:await otherArmy}
    const {deploy} = await import('./peipus-armies.js?v=carry1')
    const equipment=shields.map(({scene})=>{
      scene.traverse(prepare)
      return scene.getObjectByName('TowerShield')
    })
    const [roster,other]=await Promise.all([
      deploy(scene,blue,pivot,equipment,study,combat,swordStudy,live),
      otherArmy
    ])
    if(other)roster.opponent=other
    return roster
  }
  if (study) {
    const pair = [blue, pivot]
    pair.forEach((figure,i) => {
      figure.position.set(i-.5,0,nearestRankZ)
      figure.add(strengthPlate(insignia[4+i],i===0?'#0b1937':undefined))
      scene.add(figure)
    })
    contacts(scene,pair.map(({position})=>({x:position.x,z:position.z,s:1.08})))
    return pair
  }
  // Both ranks share each portrait and its matching plate.
  const front = insignia.map((unit, file) => {
    const figure = pivot.clone()
    figure.position.set(file - 4.5, 0, nearestRankZ - 1)
    figure.traverse(mesh => {
      if (mesh.material?.name !== 'Standard.Portrait') return
      mesh.material = mesh.material.clone()
      mesh.material.map = atlas.clone()
      mesh.material.map.offset.x = file * 204 / atlas.image.width
    })
    figure.add(strengthPlate(unit))
    return figure
  })
  // Shift the unit order while keeping both ranks on the same file centres.
  const rear = front.map((_, file) => {
    const figure = front[(file + 5) % front.length].clone()
    figure.position.set(file - 4.5, 0, nearestRankZ)
    return figure
  })
  const figures = [...front, ...rear]
  resetFigures(figures)
  scene.add(...figures)
  contacts(scene, figures.map(({position}) => ({x:position.x, z:position.z, s:1.08})))
  return figures
}

// Test simple local volumes instead of raycasting the detailed armour.
function figureHit(pivot, ray) {
  const local = ray.clone().applyMatrix4(pivot.matrixWorld.clone().invert())
  const box = (x,y,z,w,h,d) => local.intersectsBox(new T.Box3().setFromCenterAndSize(
    new T.Vector3(x,y,z), new T.Vector3(w,h,d)))
  if(pivot.userData.halberdier || pivot.userData.pancerny || pivot.userData.ottoman){
    return box(0,.48,0,.35,1,.29) || box(0,-.03,0,.52,.062,.46)
      || pivot.userData.hitWeapon(local)
  }
  if(pivot.userData.hussar){
    return box(0,.48,0,.34,1,.28) || box(0,-.03,0,.52,.062,.46)
      || box(-.17,.79,.19,.065,pivot.userData.lance?1.25:.49,.095)
  }
  return box(.02,.49,0,.38,.88,.32) || box(0,1,0,.16,.17,.16)
    || (pivot.userData.spear && box(-.133,.732,.14,.055,1.34,.055))
    || (pivot.userData.shield && !pivot.userData.banners && box(-.056,.54,.21,.44,.67,.12))
    || (pivot.userData.banners!==false && box(-.27,.85+(pivot.userData.standardLift??0),.135,.34,.48,.07))
    || box(0,.031,0,.52,.062,.42)
    || box(0,.059,-.247,.31,.13,.13)
}

export function pickFigure(figures, ray) {
  return figures.filter(p => p.visible && figureHit(p, ray)).sort((a,b) =>
    ray.origin.distanceToSquared(a.position) - ray.origin.distanceToSquared(b.position))[0]
}

export function turnFigure(canvas, figures, rayAt, changed) {
  let pivot = figures[0]
  let pointer = null, startX, initial
  const held = new Set()
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary) return
    const hit = pickFigure(figures, rayAt(e))
    if (!hit) return
    pivot = hit
    e.stopImmediatePropagation()
    canvas.setPointerCapture(e.pointerId)
    pointer = e.pointerId
    startX = e.clientX
    initial = pivot.rotation.y
  }, true)
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== pointer) return
    pivot.rotation.y = initial + (e.clientX - startX) * Math.PI / Math.min(360, innerWidth * .6)
    changed()
  })
  canvas.addEventListener('lostpointercapture', e => {
    if (e.pointerId === pointer) pointer = null
  })
  window.addEventListener('keydown', e => {
    if (!e.ctrlKey && !e.metaKey && !e.altKey && ['KeyQ','KeyE'].includes(e.code)) held.add(e.code)
  })
  window.addEventListener('keyup', e => held.delete(e.code))
  window.addEventListener('blur', () => held.clear())
  return dt => {
    const direction = Number(held.has('KeyE')) - Number(held.has('KeyQ'))
    if (direction && pointer === null) {
      pivot.rotation.y += direction * dt * 2.2
      changed()
    }
  }
}
