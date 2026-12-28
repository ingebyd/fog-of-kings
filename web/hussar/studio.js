import {grip} from './grip.js'
import {hussarFinish} from './finish.js'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

const canvas = document.querySelector('canvas')
const status = document.querySelector('#status')
const renderer = new T.WebGLRenderer({canvas, antialias:true, alpha:true})
renderer.setPixelRatio(Math.min(2, devicePixelRatio))
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 0.68
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(28, 1, 0.001, 1000)
const controls = new OrbitControls(camera, canvas)
const pmrem = new T.PMREMGenerator(renderer)
const room = new RoomEnvironment()
scene.environment = pmrem.fromScene(room, 0.04).texture
room.dispose()
pmrem.dispose()
function light(x,y,z,power,color) {
  const source = new T.DirectionalLight(color,power)
  source.position.set(x,y,z)
  scene.add(source)
}
light(-3,4,4,2.1,0xffe7c8)
light(2,2,-3,3,0xffd694)
light(2,0,3,0.65,0xcce3ff)
function draw(){renderer.render(scene,camera)}
function resize(){
  renderer.setSize(canvas.clientWidth,canvas.clientHeight,false)
  camera.aspect = canvas.clientWidth/canvas.clientHeight
  camera.updateProjectionMatrix()
  draw()
}
resize()
addEventListener('resize',resize)
controls.addEventListener('change',draw)
const nav = document.querySelector('nav')
function button(text,callback){
  const el = document.createElement('button')
  el.textContent = text
  el.onclick = ()=>{callback(el);draw()}
  nav.append(el)
  return el
}
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const model = await loader.loadAsync('./hussar.glb').catch(err=>{
  status.textContent = err.message
  throw err
})
const root = model.scene
scene.add(root)
root.updateMatrixWorld(true)
let skinned
root.traverse(node=>{if(node.isSkinnedMesh)skinned=node})
const bindPosition=new T.BufferAttribute(new Float32Array(skinned.geometry.attributes.position.count*3),3)
const point=new T.Vector3()
for(let i=0;i<bindPosition.count;i++){
  skinned.getVertexPosition(i,point).applyMatrix4(skinned.matrixWorld).toArray(bindPosition.array,3*i)
}
skinned.geometry.setAttribute('bindPosition',bindPosition)
hussarFinish(skinned.material)
const bounds = new T.Box3().setFromObject(root,true)
const center = bounds.getCenter(new T.Vector3())
const height = bounds.getSize(new T.Vector3()).y
controls.minDistance = height*0.04
controls.maxDistance = height*6
const viewButtons = []
function view(label,point,distance,angle=0){
  const el = button(label,()=>{
    viewButtons.forEach(b=>b.setAttribute('aria-pressed',b===el))
    controls.target.copy(point)
    camera.position.set(Math.sin(angle),0,Math.cos(angle)).multiplyScalar(distance*height).add(point)
    controls.update()
  })
  viewButtons.push(el)
  return el
}
const front = view('Front',center,2.78)
view('Back',center,2.78,Math.PI)
front.click()
status.remove()

const handles = []
for(const side of ['Left','Right']){
  const {target,handle,close} = grip(skinned,side,height,center)
  view(side+' hand',target,0.35,Math.sign(target.x-center.x)*0.66)
  function part(radius,length,offset,color,metalness){
    const piece = new T.Mesh(new T.CylinderGeometry(radius,radius,length,28),new T.MeshStandardMaterial({color,metalness,roughness:0.46}))
    piece.position.y=offset
    handle.add(piece)
  }
  part(0.0049,0.1,0,0x472d20,0.08)
  for(const sign of [-1,1])part(0.008,0.005,sign*0.05,0xc48e40,0.7)
  handle.visible=false
  handles.push({handle,close})
}
button('Grip test',el=>{
  const active = el.getAttribute('aria-pressed')!=='true'
  el.setAttribute('aria-pressed',active)
  handles.forEach(({handle,close})=>{close(active?1:0);handle.visible=active})
  root.updateMatrixWorld(true)
})
